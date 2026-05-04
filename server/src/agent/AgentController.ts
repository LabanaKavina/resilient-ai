/**
 * AgentController - Central orchestration component for task execution
 * 
 * Coordinates task execution, LLM interactions, tool selection, and state management.
 * Implements automatic recovery from popups and session timeouts with retry logic.
 * 
 * Requirements: 1.5, 1.6, 3.3, 3.5, 5.4, 5.5, 5.7, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7
 */

import { Page } from 'playwright';
import { StateManager } from '../state/StateManager.js';
import { LLMClient, Step } from '../llm/LLMClient.js';
import { BrowserManager } from '../browser/BrowserManager.js';
import { logger } from '../utils/logger.js';
import {
  loginTool,
  searchTool,
  clickTool,
  closePopupTool,
  detectSessionTimeout,
  type ToolResult,
  type LoginToolParams,
  type SearchToolParams,
  type ClickToolParams,
  type ClosePopupToolParams,
  type DetectSessionTimeoutParams
} from '../tools/index.js';
import { TaskState, StepState, TaskResult } from '../types/TaskState.js';

/**
 * WebSocket server interface for event emission
 */
interface WebSocketServer {
  emit(event: string, data: any): void;
}

/**
 * Tool registry mapping tool names to their implementations
 */
type ToolFunction = (page: Page, params: any) => Promise<ToolResult>;

/**
 * Retry configuration
 */
const RETRY_CONFIG = {
  maxRetries: 3,
  baseDelay: 1000, // ms
  maxDelay: 10000, // ms
  backoffMultiplier: 2,
  
  retryableErrors: [
    'ElementNotFoundError',
    'TimeoutError',
    'NetworkError',
    'PopupDetectedError',
    'SessionTimeoutError',
    'waiting for selector',
    'timeout',
    'navigation',
    'net::ERR'
  ],
  
  nonRetryableErrors: [
    'AuthenticationError',
    'InvalidCredentialsError',
    'ConfigurationError',
    'BrowserCrashError',
    'Missing required parameters'
  ]
};

/**
 * Task execution result
 */
interface ExecutionResult {
  status: 'completed' | 'failed';
  result?: any;
  error?: string;
}

/**
 * AgentController orchestrates task execution with error handling and recovery
 */
export class AgentController {
  private stateManager: StateManager;
  private llmClient: LLMClient;
  private browserManager: BrowserManager;
  private wsServer: WebSocketServer | null;
  private tools: Map<string, ToolFunction>;

  /**
   * Constructor accepting dependencies
   * 
   * @param stateManager - State persistence manager
   * @param llmClient - LLM client for step generation
   * @param browserManager - Browser lifecycle manager
   * @param wsServer - WebSocket server for real-time events (optional)
   */
  constructor(
    stateManager: StateManager,
    llmClient: LLMClient,
    browserManager: BrowserManager,
    wsServer?: WebSocketServer
  ) {
    this.stateManager = stateManager;
    this.llmClient = llmClient;
    this.browserManager = browserManager;
    this.wsServer = wsServer || null;
    
    // Initialize tool registry
    this.tools = new Map<string, ToolFunction>([
      ['loginTool', loginTool as ToolFunction],
      ['searchTool', searchTool as ToolFunction],
      ['clickTool', clickTool as ToolFunction],
      ['closePopupTool', closePopupTool as ToolFunction],
      ['detectSessionTimeout', detectSessionTimeout as ToolFunction]
    ]);
  }

  /**
   * Main task execution method
   * Requirement 1.5: Agent_Controller receives task and executes
   * Requirement 1.6: Execute tasks asynchronously
   * 
   * @param threadId - Unique task identifier
   * @param taskDescription - Natural language task description
   * @param provider - LLM provider to use ('openai', 'claude', or 'auto')
   * @returns Execution result with status and optional error
   */
  async executeTask(
    threadId: string,
    taskDescription: string,
    provider: 'openai' | 'claude' | 'auto' = 'auto'
  ): Promise<ExecutionResult> {
    const startTime = Date.now();
    
    try {
      // Emit task started event
      this.emitEvent('task_started', {
        threadId,
        timestamp: new Date().toISOString(),
        provider
      });

      // Select provider if auto
      let selectedProvider: 'openai' | 'claude' = provider === 'auto' 
        ? this.llmClient.selectProvider(taskDescription).provider
        : provider;

      if (provider === 'auto') {
        const selection = this.llmClient.selectProvider(taskDescription);
        selectedProvider = selection.provider;
        
        this.emitEvent('provider_selected', {
          threadId,
          timestamp: new Date().toISOString(),
          provider: selectedProvider,
          reason: selection.reason
        });
      }

      // Generate steps using LLM
      const steps = await this.generateSteps(taskDescription, selectedProvider);

      // Initialize task state
      const taskState: TaskState = {
        threadId,
        taskDescription,
        provider: selectedProvider,
        status: 'running',
        steps: steps.map((step, index) => ({
          index,
          description: step.description,
          tool: step.tool,
          params: step.params,
          status: 'pending',
          retryCount: 0,
          executedAt: null
        })),
        currentStepIndex: 0,
        lastSuccessfulStepIndex: -1,
        browserState: {
          url: 'about:blank',
          cookies: [],
          localStorage: '{}'
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        completedAt: null
      };

      // Save initial state
      await this.stateManager.saveTaskState(threadId, taskState);

      // Launch browser
      const page = await this.browserManager.launchBrowser(threadId);

      // Execute steps sequentially
      for (let i = 0; i < taskState.steps.length; i++) {
        const step = taskState.steps[i];
        
        // Update state to executing
        await this.stateManager.updateStepProgress(threadId, i, 'executing');
        
        this.emitEvent('step_executing', {
          threadId,
          timestamp: new Date().toISOString(),
          stepIndex: i,
          stepDescription: step.description,
          tool: step.tool
        });

        // Execute step with retry logic
        const stepResult = await this.executeStepWithRetry(step, page, threadId);

        if (stepResult.success) {
          // Update state to completed
          await this.stateManager.updateStepProgress(threadId, i, 'completed');
          
          // Update step result in state
          const currentState = await this.stateManager.getTaskState(threadId);
          if (currentState) {
            currentState.steps[i].result = stepResult.result;
            await this.stateManager.saveTaskState(threadId, currentState);
          }

          this.emitEvent('step_completed', {
            threadId,
            timestamp: new Date().toISOString(),
            stepIndex: i,
            result: stepResult.result,
            success: true
          });
        } else {
          // Step failed after all retries
          await this.stateManager.updateStepProgress(threadId, i, 'failed');
          
          // Update step error in state
          const currentState = await this.stateManager.getTaskState(threadId);
          if (currentState) {
            currentState.steps[i].error = stepResult.error;
            currentState.status = 'failed';
            await this.stateManager.saveTaskState(threadId, currentState);
          }

          this.emitEvent('error_occurred', {
            threadId,
            timestamp: new Date().toISOString(),
            error: stepResult.error || 'Step execution failed',
            stepIndex: i,
            recoverable: false
          });

          // Capture screenshot on critical error
          const screenshotPath = await this.captureScreenshot(page, threadId);

          // Save task result as failed
          const taskResult: TaskResult = {
            threadId,
            status: 'failed',
            result: {
              finalUrl: page.url(),
              pageTitle: await page.title().catch(() => ''),
              data: null,
              screenshotPath
            },
            completedAt: new Date().toISOString(),
            executionTimeMs: Date.now() - startTime
          };

          await this.stateManager.saveTaskResult(threadId, taskResult);

          // Close browser
          await this.browserManager.closeBrowser(threadId);

          this.emitEvent('task_completed', {
            threadId,
            timestamp: new Date().toISOString(),
            status: 'failed',
            result: taskResult.result
          });

          return {
            status: 'failed',
            error: stepResult.error
          };
        }
      }

      // All steps completed successfully
      const finalState = await this.stateManager.getTaskState(threadId);
      if (finalState) {
        finalState.status = 'completed';
        finalState.completedAt = new Date().toISOString();
        await this.stateManager.saveTaskState(threadId, finalState);
      }

      // Save browser state
      const browserState = await this.browserManager.saveBrowserState(threadId);

      // Save task result
      const taskResult: TaskResult = {
        threadId,
        status: 'completed',
        result: {
          finalUrl: page.url(),
          pageTitle: await page.title().catch(() => ''),
          data: finalState?.steps.map(s => s.result) || [],
          screenshotPath: null
        },
        completedAt: new Date().toISOString(),
        executionTimeMs: Date.now() - startTime
      };

      await this.stateManager.saveTaskResult(threadId, taskResult);

      // Close browser
      await this.browserManager.closeBrowser(threadId);

      this.emitEvent('task_completed', {
        threadId,
        timestamp: new Date().toISOString(),
        status: 'completed',
        result: taskResult.result
      });

      return {
        status: 'completed',
        result: taskResult.result
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      
      logger.errorWithStack('Task execution failed', error, threadId);

      this.emitEvent('error_occurred', {
        threadId,
        timestamp: new Date().toISOString(),
        error: errorMessage,
        stepIndex: -1,
        recoverable: false
      });

      this.emitEvent('task_completed', {
        threadId,
        timestamp: new Date().toISOString(),
        status: 'failed',
        result: { error: errorMessage }
      });

      // Try to close browser
      await this.browserManager.closeBrowser(threadId).catch(() => {});

      return {
        status: 'failed',
        error: errorMessage
      };
    }
  }

  /**
   * Generate executable steps from task description
   * Requirement 3.5: Generate steps using LLM
   * 
   * @param taskDescription - Natural language task description
   * @param provider - LLM provider to use
   * @returns Array of step objects
   */
  async generateSteps(
    taskDescription: string,
    provider: 'openai' | 'claude'
  ): Promise<Step[]> {
    try {
      const steps = await this.llmClient.generateSteps(taskDescription, provider);
      
      // Validate all steps
      for (let i = 0; i < steps.length; i++) {
        const validationError = this.validateStep(steps[i]);
        if (validationError) {
          throw new Error(`Step ${i} validation failed: ${validationError}`);
        }
      }

      return steps;
    } catch (error) {
      throw new Error(
        `Failed to generate steps: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Validate a single step
   * Requirement 3.3: Validate step has valid tool name
   * 
   * @param step - Step to validate
   * @returns Error message if invalid, null if valid
   */
  private validateStep(step: Step): string | null {
    if (!step.tool) {
      return 'Step missing tool name';
    }

    if (!this.tools.has(step.tool)) {
      return `Invalid tool name: ${step.tool}. Available tools: ${Array.from(this.tools.keys()).join(', ')}`;
    }

    if (!step.params || typeof step.params !== 'object') {
      return 'Step missing valid params object';
    }

    return null;
  }

  /**
   * Execute a single step with automatic retry logic
   * Requirement 6.5: Retry failed steps up to 3 times
   * Requirement 6.6: Implement exponential backoff
   * 
   * @param step - Step to execute
   * @param page - Playwright page object
   * @param threadId - Task thread ID
   * @returns Tool result
   */
  private async executeStepWithRetry(
    step: StepState,
    page: Page,
    threadId: string
  ): Promise<ToolResult> {
    let lastError: string = '';
    
    for (let attempt = 0; attempt <= RETRY_CONFIG.maxRetries; attempt++) {
      try {
        // Execute the step
        const result = await this.executeStep(step, page, threadId);
        
        if (result.success) {
          return result;
        }

        lastError = result.error || 'Unknown error';

        // Check if error is retryable
        if (!this.isRetryableError(lastError)) {
          return result;
        }

        // If not the last attempt, wait with exponential backoff
        if (attempt < RETRY_CONFIG.maxRetries) {
          const delay = Math.min(
            RETRY_CONFIG.baseDelay * Math.pow(RETRY_CONFIG.backoffMultiplier, attempt),
            RETRY_CONFIG.maxDelay
          );

          // Log retry attempt
          // Requirement 13.4: Log error message, stack trace, Thread_ID
          logger.warn(
            `Step ${step.index} failed (attempt ${attempt + 1}/${RETRY_CONFIG.maxRetries + 1}), retrying in ${delay}ms`,
            {
              threadId,
              stepIndex: step.index,
              attempt: attempt + 1,
              maxAttempts: RETRY_CONFIG.maxRetries + 1,
              error: lastError,
              retryDelay: delay
            }
          );

          // Update retry count in state
          const currentState = await this.stateManager.getTaskState(threadId);
          if (currentState && currentState.steps[step.index]) {
            currentState.steps[step.index].retryCount = attempt + 1;
            await this.stateManager.saveTaskState(threadId, currentState);
          }

          await this.sleep(delay);
        }

      } catch (error) {
        lastError = error instanceof Error ? error.message : 'Unknown error';
        
        if (!this.isRetryableError(lastError) || attempt === RETRY_CONFIG.maxRetries) {
          return {
            success: false,
            error: lastError
          };
        }

        // Wait before retry
        if (attempt < RETRY_CONFIG.maxRetries) {
          const delay = Math.min(
            RETRY_CONFIG.baseDelay * Math.pow(RETRY_CONFIG.backoffMultiplier, attempt),
            RETRY_CONFIG.maxDelay
          );
          await this.sleep(delay);
        }
      }
    }

    return {
      success: false,
      error: `Step failed after ${RETRY_CONFIG.maxRetries + 1} attempts: ${lastError}`
    };
  }

  /**
   * Execute a single step with automatic recovery
   * Requirement 6.1: Detect popup errors and invoke closePopupTool
   * Requirement 6.2: Retry original step after popup closure
   * Requirement 6.3: Detect session timeout and invoke loginTool
   * Requirement 6.4: Resume execution after re-authentication
   * 
   * @param step - Step to execute
   * @param page - Playwright page object
   * @param threadId - Task thread ID
   * @returns Tool result
   */
  private async executeStep(
    step: StepState,
    page: Page,
    threadId: string
  ): Promise<ToolResult> {
    // Get tool function
    const toolFunction = this.tools.get(step.tool);
    
    if (!toolFunction) {
      return {
        success: false,
        error: `Tool not found: ${step.tool}`
      };
    }

    try {
      // Execute the tool
      const result = await toolFunction(page, step.params);

      // If execution failed, check for popup or session timeout
      if (!result.success) {
        // Check for popup
        const popupDetected = await this.detectPopup(page);
        if (popupDetected) {
          // Log popup detection
          // Requirement 13.4: Log error message, stack trace, Thread_ID
          logger.info(`Popup detected during step ${step.index}, attempting to close`, {
            threadId,
            stepIndex: step.index,
            toolName: step.tool
          });
          
          this.emitEvent('error_occurred', {
            threadId,
            timestamp: new Date().toISOString(),
            error: 'Popup detected',
            stepIndex: step.index,
            recoverable: true
          });

          // Close popup
          const closeResult = await closePopupTool(page, {});
          
          if (closeResult.success) {
            logger.info(`Popup closed, retrying step ${step.index}`, {
              threadId,
              stepIndex: step.index
            });
            
            // Retry the original step
            return await toolFunction(page, step.params);
          }
        }

        // Check for session timeout
        const timeoutDetected = await this.detectTimeout(page);
        if (timeoutDetected) {
          // Log session timeout detection
          // Requirement 13.4: Log error message, stack trace, Thread_ID
          logger.info(`Session timeout detected during step ${step.index}, attempting re-login`, {
            threadId,
            stepIndex: step.index,
            toolName: step.tool
          });
          
          this.emitEvent('error_occurred', {
            threadId,
            timestamp: new Date().toISOString(),
            error: 'Session timeout detected',
            stepIndex: step.index,
            recoverable: true
          });

          // Get stored credentials from task state
          const taskState = await this.stateManager.getTaskState(threadId);
          const loginStep = taskState?.steps.find(s => s.tool === 'loginTool');
          
          if (loginStep && loginStep.params) {
            // Re-authenticate
            const loginResult = await loginTool(page, loginStep.params as LoginToolParams);
            
            if (loginResult.success) {
              logger.info(`Re-authentication successful, retrying step ${step.index}`, {
                threadId,
                stepIndex: step.index
              });
              
              // Retry the original step
              return await toolFunction(page, step.params);
            }
          }
        }
      }

      return result;

    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Resume task execution after crash
   * Requirement 5.4: Query Redis for last successful step
   * Requirement 5.5: Restore browser state
   * Requirement 5.7: Resume from next step
   * 
   * @param threadId - Task thread ID
   * @returns Execution result
   */
  async resumeTask(threadId: string): Promise<ExecutionResult> {
    try {
      // Get task state from Redis
      const taskState = await this.stateManager.getTaskState(threadId);
      
      if (!taskState) {
        // Log error
        // Requirement 13.4: Log error message, stack trace, Thread_ID
        logger.error(`Task state not found for thread ${threadId}`, {
          threadId,
          operation: 'resumeTask'
        });

        return {
          status: 'failed',
          error: `Task state not found for thread ${threadId}`
        };
      }

      if (taskState.status !== 'running') {
        // Log error
        logger.error(`Task is not in running state: ${taskState.status}`, {
          threadId,
          status: taskState.status,
          operation: 'resumeTask'
        });

        return {
          status: 'failed',
          error: `Task is not in running state: ${taskState.status}`
        };
      }

      logger.info(`Resuming task ${threadId} from step ${taskState.lastSuccessfulStepIndex + 1}`, {
        threadId,
        lastSuccessfulStepIndex: taskState.lastSuccessfulStepIndex,
        totalSteps: taskState.steps.length
      });

      // Launch new browser
      const page = await this.browserManager.launchBrowser(threadId);

      // Restore browser state if available
      if (taskState.browserState && taskState.browserState.url !== 'about:blank') {
        try {
          await this.browserManager.restoreBrowserState(threadId, taskState.browserState);
        } catch (error) {
          // Log warning
          logger.warn(`Failed to restore browser state`, {
            threadId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }

      // Resume from next step after last successful
      const startIndex = taskState.lastSuccessfulStepIndex + 1;
      const startTime = Date.now();

      for (let i = startIndex; i < taskState.steps.length; i++) {
        const step = taskState.steps[i];
        
        // Update state to executing
        await this.stateManager.updateStepProgress(threadId, i, 'executing');
        
        this.emitEvent('step_executing', {
          threadId,
          timestamp: new Date().toISOString(),
          stepIndex: i,
          stepDescription: step.description,
          tool: step.tool
        });

        // Execute step with retry logic
        const stepResult = await this.executeStepWithRetry(step, page, threadId);

        if (stepResult.success) {
          await this.stateManager.updateStepProgress(threadId, i, 'completed');
          
          const currentState = await this.stateManager.getTaskState(threadId);
          if (currentState) {
            currentState.steps[i].result = stepResult.result;
            await this.stateManager.saveTaskState(threadId, currentState);
          }

          this.emitEvent('step_completed', {
            threadId,
            timestamp: new Date().toISOString(),
            stepIndex: i,
            result: stepResult.result,
            success: true
          });
        } else {
          // Step failed
          await this.stateManager.updateStepProgress(threadId, i, 'failed');
          
          const currentState = await this.stateManager.getTaskState(threadId);
          if (currentState) {
            currentState.steps[i].error = stepResult.error;
            currentState.status = 'failed';
            await this.stateManager.saveTaskState(threadId, currentState);
          }

          // Capture screenshot
          const screenshotPath = await this.captureScreenshot(page, threadId);

          await this.browserManager.closeBrowser(threadId);

          return {
            status: 'failed',
            error: stepResult.error
          };
        }
      }

      // All steps completed
      const finalState = await this.stateManager.getTaskState(threadId);
      if (finalState) {
        finalState.status = 'completed';
        finalState.completedAt = new Date().toISOString();
        await this.stateManager.saveTaskState(threadId, finalState);
      }

      // Save task result
      const taskResult: TaskResult = {
        threadId,
        status: 'completed',
        result: {
          finalUrl: page.url(),
          pageTitle: await page.title().catch(() => ''),
          data: finalState?.steps.map(s => s.result) || [],
          screenshotPath: null
        },
        completedAt: new Date().toISOString(),
        executionTimeMs: Date.now() - startTime
      };

      await this.stateManager.saveTaskResult(threadId, taskResult);
      await this.browserManager.closeBrowser(threadId);

      this.emitEvent('task_completed', {
        threadId,
        timestamp: new Date().toISOString(),
        status: 'completed',
        result: taskResult.result
      });

      return {
        status: 'completed',
        result: taskResult.result
      };

    } catch (error) {
      return {
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Detect if a popup is present on the page
   * 
   * @param page - Playwright page object
   * @returns True if popup detected
   */
  private async detectPopup(page: Page): Promise<boolean> {
    const popupSelectors = [
      '[role="dialog"]',
      '.modal',
      '.popup',
      '[class*="overlay"]',
      '[aria-modal="true"]'
    ];

    for (const selector of popupSelectors) {
      try {
        const element = await page.$(selector);
        if (element && await element.isVisible()) {
          return true;
        }
      } catch (error) {
        continue;
      }
    }

    return false;
  }

  /**
   * Detect if session timeout occurred
   * 
   * @param page - Playwright page object
   * @returns True if timeout detected
   */
  private async detectTimeout(page: Page): Promise<boolean> {
    const result = await detectSessionTimeout(page, {});
    return result.success && result.result?.detected === true;
  }

  /**
   * Capture screenshot on critical error
   * Requirement 6.7: Capture screenshot and store file path
   * 
   * @param page - Playwright page object
   * @param threadId - Task thread ID
   * @returns Screenshot file path or null
   */
  private async captureScreenshot(page: Page, threadId: string): Promise<string | null> {
    try {
      const screenshotPath = `screenshots/${threadId}-${Date.now()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
      
      // Log screenshot capture
      logger.info('Screenshot captured', {
        threadId,
        screenshotPath
      });

      return screenshotPath;
    } catch (error) {
      // Log error
      // Requirement 13.4: Log error message, stack trace, Thread_ID
      logger.errorWithStack('Failed to capture screenshot', error, threadId);
      return null;
    }
  }

  /**
   * Check if an error is retryable
   * 
   * @param error - Error message
   * @returns True if retryable
   */
  private isRetryableError(error: string): boolean {
    const lowerError = error.toLowerCase();
    
    // Check non-retryable errors first
    for (const nonRetryable of RETRY_CONFIG.nonRetryableErrors) {
      if (lowerError.includes(nonRetryable.toLowerCase())) {
        return false;
      }
    }

    // Check retryable errors
    for (const retryable of RETRY_CONFIG.retryableErrors) {
      if (lowerError.includes(retryable.toLowerCase())) {
        return true;
      }
    }

    // Default to retryable for unknown errors
    return true;
  }

  /**
   * Emit WebSocket event
   * 
   * @param event - Event name
   * @param data - Event data
   */
  private emitEvent(event: string, data: any): void {
    if (this.wsServer) {
      try {
        this.wsServer.emit(event, data);
      } catch (error) {
        // Log error
        // Requirement 13.4: Log error message, stack trace, Thread_ID
        logger.errorWithStack(`Failed to emit event ${event}`, error, data.threadId, {
          event,
          data
        });
      }
    }
  }

  /**
   * Sleep utility for delays
   * 
   * @param ms - Milliseconds to sleep
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
