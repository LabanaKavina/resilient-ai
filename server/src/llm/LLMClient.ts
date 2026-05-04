import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';
import { logger } from '../utils/logger.js';

/**
 * Configuration for LLM providers
 */
interface ProviderConfig {
  model: string;
  temperature: number;
  maxTokens: number;
  timeout: number;
}

/**
 * Step object structure returned by LLM
 */
export interface Step {
  description: string;
  tool: string;
  params: Record<string, any>;
}

/**
 * Provider selection result
 */
export interface ProviderSelection {
  provider: 'openai' | 'claude';
  reason: string;
}

/**
 * LLM Client for interacting with OpenAI and Anthropic via Vercel AI SDK
 * Handles provider selection, step generation, and fallback mechanisms
 */
export class LLMClient {
  private openai: ReturnType<typeof createOpenAI>;
  private anthropic: ReturnType<typeof createAnthropic>;
  private providerConfig: Record<'openai' | 'claude', ProviderConfig>;

  /**
   * Initialize LLM Client with API keys
   * @param openaiApiKey - OpenAI API key
   * @param anthropicApiKey - Anthropic API key
   */
  constructor(openaiApiKey: string, anthropicApiKey: string) {
    // Initialize OpenAI client
    this.openai = createOpenAI({
      apiKey: openaiApiKey,
    });

    // Initialize Anthropic client
    this.anthropic = createAnthropic({
      apiKey: anthropicApiKey,
    });

    // Configure provider settings
    this.providerConfig = {
      openai: {
        model: 'gpt-4o',
        temperature: 0.7,
        maxTokens: 2000,
        timeout: 30000,
      },
      claude: {
        model: 'claude-3-5-sonnet-20241022',
        temperature: 0.7,
        maxTokens: 4000,
        timeout: 45000,
      },
    };
  }

  /**
   * Select the appropriate LLM provider based on task complexity
   * Implements automatic provider selection algorithm
   * 
   * @param taskDescription - Natural language task description
   * @param userPreference - Optional user preference ('openai', 'claude', or 'auto')
   * @returns Selected provider and reason
   */
  selectProvider(
    taskDescription: string,
    userPreference?: 'openai' | 'claude' | 'auto'
  ): ProviderSelection {
    // If user explicitly selected a provider, use it
    if (userPreference === 'openai') {
      return {
        provider: 'openai',
        reason: 'User selected OpenAI',
      };
    }

    if (userPreference === 'claude') {
      return {
        provider: 'claude',
        reason: 'User selected Claude',
      };
    }

    // Automatic selection based on task complexity
    const complexKeywords = [
      'analyze',
      'compare',
      'decide',
      'evaluate',
      'reason',
      'determine',
      'assess',
      'judge',
      'consider',
      'weigh',
    ];

    const simpleKeywords = [
      'click',
      'login',
      'search',
      'navigate',
      'fill',
      'submit',
      'open',
      'close',
      'scroll',
      'type',
    ];

    const lowerTask = taskDescription.toLowerCase();

    // Count keyword matches
    const complexScore = complexKeywords.filter((kw) =>
      lowerTask.includes(kw)
    ).length;

    const simpleScore = simpleKeywords.filter((kw) =>
      lowerTask.includes(kw)
    ).length;

    // Select provider based on complexity
    if (complexScore > simpleScore) {
      return {
        provider: 'claude',
        reason: 'Auto-selected based on task complexity (complex reasoning required)',
      };
    } else if (simpleScore > 0) {
      return {
        provider: 'openai',
        reason: 'Auto-selected based on task complexity (simple actions)',
      };
    } else {
      return {
        provider: 'openai',
        reason: 'Auto-selected (default provider)',
      };
    }
  }

  /**
   * Generate executable steps from task description using LLM
   * 
   * @param taskDescription - Natural language task description
   * @param provider - LLM provider to use
   * @returns Array of step objects
   */
  async generateSteps(
    taskDescription: string,
    provider: 'openai' | 'claude'
  ): Promise<Step[]> {
    const prompt = this.buildStepGenerationPrompt(taskDescription);
    const config = this.providerConfig[provider];

    // Select the appropriate model
    const model =
      provider === 'claude'
        ? this.anthropic(config.model)
        : this.openai(config.model);

    const startTime = Date.now();

    try {
      const { text, usage } = await generateText({
        model,
        prompt,
        temperature: config.temperature,
      });

      const executionTimeMs = Date.now() - startTime;

      // Log LLM call
      // Requirement 13.2: Log provider name, model, token count
      logger.llmCall(provider, config.model, usage?.totalTokens, {
        executionTimeMs,
        promptTokens: usage?.promptTokens,
        completionTokens: usage?.completionTokens
      });

      // Parse JSON response
      const steps = this.parseStepsFromResponse(text);
      
      // Validate steps
      this.validateSteps(steps);

      return steps;
    } catch (error) {
      const executionTimeMs = Date.now() - startTime;
      
      // Log error
      logger.errorWithStack(
        `Failed to generate steps with ${provider}`,
        error,
        undefined,
        { executionTimeMs, provider, model: config.model }
      );

      throw new Error(
        `Failed to generate steps with ${provider}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  /**
   * Call LLM with automatic fallback to alternative provider
   * 
   * @param prompt - Prompt to send to LLM
   * @param primaryProvider - Primary provider to try first
   * @returns LLM response text
   */
  async callWithFallback(
    prompt: string,
    primaryProvider: 'openai' | 'claude'
  ): Promise<{ text: string; provider: 'openai' | 'claude' }> {
    const alternativeProvider: 'openai' | 'claude' =
      primaryProvider === 'openai' ? 'claude' : 'openai';

    // Try primary provider
    try {
      logger.debug(`Attempting LLM call with primary provider: ${primaryProvider}`);
      const text = await this.callProvider(prompt, primaryProvider);
      return { text, provider: primaryProvider };
    } catch (primaryError) {
      logger.error(
        `Primary provider ${primaryProvider} failed, attempting fallback`,
        {
          primaryProvider,
          alternativeProvider,
          error: primaryError instanceof Error ? primaryError.message : String(primaryError)
        }
      );

      // Try alternative provider
      try {
        logger.debug(`Falling back to alternative provider: ${alternativeProvider}`);
        const text = await this.callProvider(prompt, alternativeProvider);
        return { text, provider: alternativeProvider };
      } catch (fallbackError) {
        logger.errorWithStack(
          'Both LLM providers failed',
          fallbackError,
          undefined,
          {
            primaryProvider,
            alternativeProvider,
            primaryError: primaryError instanceof Error ? primaryError.message : String(primaryError)
          }
        );

        throw new Error(
          `Both providers failed. Primary (${primaryProvider}): ${
            primaryError instanceof Error ? primaryError.message : String(primaryError)
          }, Fallback (${alternativeProvider}): ${
            fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
          }`
        );
      }
    }
  }

  /**
   * Call a specific provider with exponential backoff for rate limits
   * 
   * @param prompt - Prompt to send
   * @param provider - Provider to use
   * @param retryCount - Current retry attempt
   * @returns LLM response text
   */
  private async callProvider(
    prompt: string,
    provider: 'openai' | 'claude',
    retryCount: number = 0
  ): Promise<string> {
    const config = this.providerConfig[provider];
    const model =
      provider === 'claude'
        ? this.anthropic(config.model)
        : this.openai(config.model);

    const startTime = Date.now();

    try {
      const { text, usage } = await generateText({
        model,
        prompt,
        temperature: config.temperature,
      });

      const executionTimeMs = Date.now() - startTime;

      // Log LLM call
      // Requirement 13.2: Log provider name, model, token count
      logger.llmCall(provider, config.model, usage?.totalTokens, {
        executionTimeMs,
        promptTokens: usage?.promptTokens,
        completionTokens: usage?.completionTokens,
        retryCount
      });

      return text;
    } catch (error) {
      const executionTimeMs = Date.now() - startTime;

      // Check if it's a rate limit error
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      const isRateLimit =
        errorMessage.includes('rate limit') ||
        errorMessage.includes('429') ||
        errorMessage.includes('too many requests');

      if (isRateLimit && retryCount < 3) {
        // Exponential backoff: 1s, 2s, 4s
        const delay = Math.pow(2, retryCount) * 1000;
        
        logger.warn(`Rate limit hit for ${provider}, retrying in ${delay}ms`, {
          attempt: retryCount + 1,
          maxAttempts: 3,
          provider,
          model: config.model
        });

        await this.sleep(delay);
        return this.callProvider(prompt, provider, retryCount + 1);
      }

      // Log error
      logger.errorWithStack(
        `LLM call failed for ${provider}`,
        error,
        undefined,
        { executionTimeMs, provider, model: config.model, retryCount }
      );

      throw error;
    }
  }

  /**
   * Build the step generation prompt template
   * 
   * @param taskDescription - Task description to include in prompt
   * @returns Formatted prompt
   */
  private buildStepGenerationPrompt(taskDescription: string): string {
    return `You are an automation agent that breaks down tasks into executable browser automation steps.

Available tools:
- loginTool: Authenticate on a website
  Parameters: url, username, password, usernameSelector, passwordSelector, submitSelector
- searchTool: Execute a search query
  Parameters: query, searchBoxSelector, submitSelector
- clickTool: Click an element
  Parameters: selector, waitForNavigation (boolean)
- closePopupTool: Close modal dialogs
  Parameters: selectors (array of selector strings)
- detectSessionTimeout: Check for expired sessions
  Parameters: indicators (array of timeout indicator selectors)

Task: ${taskDescription}

Generate a JSON array of steps to complete this task. Each step should have:
- description: Human-readable description of what the step does
- tool: Tool name to use (must be one of the available tools)
- params: Parameters object for the tool

Example output:
[
  {
    "description": "Navigate to login page",
    "tool": "clickTool",
    "params": { "selector": "a[href='/login']", "waitForNavigation": true }
  },
  {
    "description": "Log in with credentials",
    "tool": "loginTool",
    "params": {
      "url": "https://example.com/login",
      "username": "user@example.com",
      "password": "password123",
      "usernameSelector": "#username",
      "passwordSelector": "#password",
      "submitSelector": "button[type='submit']"
    }
  }
]

IMPORTANT: Respond with ONLY the JSON array, no additional text or markdown formatting.`;
  }

  /**
   * Parse steps from LLM response text
   * 
   * @param responseText - Raw LLM response
   * @returns Parsed step objects
   */
  private parseStepsFromResponse(responseText: string): Step[] {
    // Remove markdown code blocks if present
    let cleanedText = responseText.trim();
    if (cleanedText.startsWith('```')) {
      cleanedText = cleanedText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
    }

    try {
      const parsed = JSON.parse(cleanedText);
      
      // Ensure it's an array
      if (!Array.isArray(parsed)) {
        throw new Error('Response is not an array');
      }

      return parsed;
    } catch (error) {
      throw new Error(
        `Failed to parse LLM response as JSON: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  /**
   * Validate that steps have required fields
   * 
   * @param steps - Steps to validate
   * @throws Error if validation fails
   */
  private validateSteps(steps: Step[]): void {
    const validTools = [
      'loginTool',
      'searchTool',
      'clickTool',
      'closePopupTool',
      'detectSessionTimeout',
    ];

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];

      if (!step.description || typeof step.description !== 'string') {
        throw new Error(`Step ${i} missing valid description`);
      }

      if (!step.tool || typeof step.tool !== 'string') {
        throw new Error(`Step ${i} missing valid tool`);
      }

      if (!validTools.includes(step.tool)) {
        throw new Error(
          `Step ${i} has invalid tool: ${step.tool}. Must be one of: ${validTools.join(', ')}`
        );
      }

      if (!step.params || typeof step.params !== 'object') {
        throw new Error(`Step ${i} missing valid params object`);
      }
    }
  }

  /**
   * Sleep utility for exponential backoff
   * 
   * @param ms - Milliseconds to sleep
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
