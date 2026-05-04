/**
 * Tool Execution Logger Utility
 * Wraps tool execution with automatic logging
 * 
 * Requirement 13.3: Log tool name, parameters, execution time
 */

import { Page } from 'playwright';
import { logger } from './logger.js';

/**
 * Tool result structure
 */
export interface ToolResult {
  success: boolean;
  result?: any;
  error?: string;
}

/**
 * Tool function type
 */
export type ToolFunction<T = any> = (page: Page, params: T) => Promise<ToolResult>;

/**
 * Wrap a tool function with execution logging
 * 
 * @param toolName - Name of the tool
 * @param toolFunction - Tool function to wrap
 * @returns Wrapped tool function with logging
 */
export function withToolLogging<T = any>(
  toolName: string,
  toolFunction: ToolFunction<T>
): ToolFunction<T> {
  return async (page: Page, params: T): Promise<ToolResult> => {
    const startTime = Date.now();
    
    try {
      // Execute the tool
      const result = await toolFunction(page, params);
      
      const executionTimeMs = Date.now() - startTime;
      
      // Log tool execution
      // Requirement 13.3: Log tool name, parameters, execution time
      logger.toolExecution(toolName, params as Record<string, any>, executionTimeMs, {
        success: result.success,
        hasError: !!result.error
      });
      
      return result;
    } catch (error) {
      const executionTimeMs = Date.now() - startTime;
      
      // Log error
      logger.errorWithStack(
        `Tool execution failed: ${toolName}`,
        error,
        undefined,
        {
          toolName,
          params,
          executionTimeMs
        }
      );
      
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  };
}

/**
 * Log tool execution start
 * 
 * @param toolName - Name of the tool
 * @param params - Tool parameters
 */
export function logToolStart(toolName: string, params: Record<string, any>): void {
  logger.debug(`Tool execution started: ${toolName}`, {
    toolName,
    params
  });
}

/**
 * Log tool execution completion
 * 
 * @param toolName - Name of the tool
 * @param executionTimeMs - Execution time in milliseconds
 * @param success - Whether execution was successful
 */
export function logToolComplete(
  toolName: string,
  executionTimeMs: number,
  success: boolean
): void {
  logger.debug(`Tool execution completed: ${toolName}`, {
    toolName,
    executionTimeMs,
    success
  });
}
