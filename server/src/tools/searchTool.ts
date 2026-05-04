import { Page } from 'playwright';
import { logger } from '../utils/logger.js';

/**
 * Parameters for searchTool
 */
export interface SearchToolParams {
  query: string;
  searchBoxSelector: string;
  submitSelector: string;
}

/**
 * Tool result structure
 */
export interface ToolResult {
  success: boolean;
  result?: any;
  error?: string;
}

/**
 * searchTool executes a search query on a target website
 * 
 * @param page - Playwright Page object
 * @param params - Search parameters including query and selectors
 * @returns Tool result with success indicator and optional error message
 */
export async function searchTool(page: Page, params: SearchToolParams): Promise<ToolResult> {
  const startTime = Date.now();
  
  try {
    const { query, searchBoxSelector, submitSelector } = params;

    // Validate required parameters
    if (!query || !searchBoxSelector || !submitSelector) {
      return {
        success: false,
        error: 'Missing required parameters for searchTool'
      };
    }

    // Wait for search box to be visible
    await page.waitForSelector(searchBoxSelector, { state: 'visible', timeout: 20000 });

    // Fill search box with query
    await page.fill(searchBoxSelector, query);

    // Click submit button
    await page.click(submitSelector);

    // Wait for navigation/results to load
    await page.waitForLoadState('networkidle', { timeout: 30000 });

    // Get final URL
    const finalUrl = page.url();

    const executionTimeMs = Date.now() - startTime;
    
    // Log tool execution
    // Requirement 13.3: Log tool name, parameters, execution time
    logger.toolExecution('searchTool', params, executionTimeMs, {
      success: true,
      finalUrl
    });

    return {
      success: true,
      result: {
        message: 'Search executed successfully',
        query,
        finalUrl,
        timestamp: new Date().toISOString()
      }
    };
  } catch (error) {
    const executionTimeMs = Date.now() - startTime;
    
    // Log error
    logger.errorWithStack('searchTool execution failed', error, undefined, {
      toolName: 'searchTool',
      params,
      executionTimeMs
    });

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error during search'
    };
  }
}
