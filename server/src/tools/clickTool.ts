import { Page } from 'playwright';
import { logger } from '../utils/logger.js';

/**
 * Parameters for clickTool
 */
export interface ClickToolParams {
  selector: string;
  waitForNavigation?: boolean;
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
 * clickTool clicks an element on the page with safe scrolling
 * 
 * @param page - Playwright Page object
 * @param params - Click parameters including selector and navigation wait flag
 * @returns Tool result with success indicator and optional error message
 */
export async function clickTool(page: Page, params: ClickToolParams): Promise<ToolResult> {
  const startTime = Date.now();
  
  try {
    const { selector, waitForNavigation = true } = params;

    // Validate required parameters
    if (!selector) {
      return {
        success: false,
        error: 'Missing required selector parameter for clickTool'
      };
    }

    // Wait for element to be visible
    await page.waitForSelector(selector, { state: 'visible', timeout: 20000 });

    // Get the element
    const element = await page.$(selector);
    
    if (!element) {
      return {
        success: false,
        error: `Element not found: ${selector}`
      };
    }

    // Scroll element into view if needed
    await element.scrollIntoViewIfNeeded();

    // Wait a moment for any scroll animations
    await page.waitForTimeout(500);

    // Click the element
    await element.click();

    // Wait for network idle after click if requested
    if (waitForNavigation) {
      try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
      } catch (error) {
        // Network idle timeout is not critical, continue
        logger.warn('Network idle timeout after click, continuing', { selector });
      }
    }

    // Get final URL
    const finalUrl = page.url();

    const executionTimeMs = Date.now() - startTime;
    
    // Log tool execution
    // Requirement 13.3: Log tool name, parameters, execution time
    logger.toolExecution('clickTool', params, executionTimeMs, {
      success: true,
      finalUrl
    });

    return {
      success: true,
      result: {
        message: 'Click executed successfully',
        selector,
        finalUrl,
        timestamp: new Date().toISOString()
      }
    };
  } catch (error) {
    const executionTimeMs = Date.now() - startTime;
    
    // Log error
    logger.errorWithStack('clickTool execution failed', error, undefined, {
      toolName: 'clickTool',
      params,
      executionTimeMs
    });

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error during click'
    };
  }
}
