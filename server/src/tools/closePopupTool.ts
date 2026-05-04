import { Page } from 'playwright';
import { logger } from '../utils/logger.js';

/**
 * Parameters for closePopupTool
 */
export interface ClosePopupToolParams {
  selectors?: string[];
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
 * Default popup selectors to check
 */
const DEFAULT_POPUP_SELECTORS = [
  '[role="dialog"]',
  '.modal',
  '.popup',
  '[class*="overlay"]',
  '[class*="modal"]',
  '[class*="popup"]',
  '[class*="dialog"]',
  '[aria-modal="true"]',
  '.close-button',
  '[aria-label*="close"]',
  '[aria-label*="Close"]',
  'button[class*="close"]',
  'button[class*="dismiss"]'
];

/**
 * closePopupTool detects and closes modal dialogs or popups
 * 
 * @param page - Playwright Page object
 * @param params - Optional array of custom popup selectors
 * @returns Tool result with success indicator and optional error message
 */
export async function closePopupTool(page: Page, params: ClosePopupToolParams = {}): Promise<ToolResult> {
  const startTime = Date.now();
  
  try {
    const { selectors = DEFAULT_POPUP_SELECTORS } = params;

    const closedPopups: string[] = [];
    let popupFound = false;

    // Check each selector for visible popups
    for (const selector of selectors) {
      try {
        // Check if element exists and is visible
        const element = await page.$(selector);
        
        if (element) {
          const isVisible = await element.isVisible();
          
          if (isVisible) {
            popupFound = true;
            
            // Try to click the element (close button or overlay)
            try {
              await element.click({ timeout: 2000 });
              closedPopups.push(selector);
              
              // Wait a moment for popup to close
              await page.waitForTimeout(500);
              
              // Check if popup is still visible
              const stillVisible = await element.isVisible().catch(() => false);
              if (!stillVisible) {
                // Successfully closed, break to avoid clicking multiple times
                break;
              }
            } catch (clickError) {
              // Element might not be clickable, try next selector
              logger.warn(`Could not click popup selector ${selector}`, {
                error: clickError instanceof Error ? clickError.message : String(clickError)
              });
            }
          }
        }
      } catch (error) {
        // Selector might not exist, continue to next
        continue;
      }
    }

    const executionTimeMs = Date.now() - startTime;

    if (!popupFound) {
      // Log tool execution
      logger.toolExecution('closePopupTool', params, executionTimeMs, {
        success: true,
        popupFound: false
      });

      return {
        success: true,
        result: {
          message: 'No popup detected',
          timestamp: new Date().toISOString()
        }
      };
    }

    if (closedPopups.length > 0) {
      // Log tool execution
      logger.toolExecution('closePopupTool', params, executionTimeMs, {
        success: true,
        popupFound: true,
        closedSelectors: closedPopups
      });

      return {
        success: true,
        result: {
          message: 'Popup closed successfully',
          closedSelectors: closedPopups,
          timestamp: new Date().toISOString()
        }
      };
    }

    // Log tool execution
    logger.toolExecution('closePopupTool', params, executionTimeMs, {
      success: false,
      popupFound: true,
      closedSelectors: []
    });

    return {
      success: false,
      error: 'Popup detected but could not be closed'
    };
  } catch (error) {
    const executionTimeMs = Date.now() - startTime;
    
    // Log error
    logger.errorWithStack('closePopupTool execution failed', error, undefined, {
      toolName: 'closePopupTool',
      params,
      executionTimeMs
    });

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error during popup closure'
    };
  }
}
