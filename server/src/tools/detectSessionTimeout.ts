import { Page } from 'playwright';
import { logger } from '../utils/logger.js';

/**
 * Parameters for detectSessionTimeout
 */
export interface DetectSessionTimeoutParams {
  indicators?: string[];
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
 * Default session timeout indicators to check
 */
const DEFAULT_TIMEOUT_INDICATORS = [
  'text=session expired',
  'text=Session Expired',
  'text=SESSION EXPIRED',
  'text=please log in',
  'text=Please log in',
  'text=Please Log In',
  'text=authentication required',
  'text=Authentication Required',
  'text=login required',
  'text=Login Required',
  'text=your session has expired',
  'text=Your session has expired',
  '[name="username"]',
  '[name="password"]',
  '[type="password"]',
  '#username',
  '#password',
  '[id*="login"]',
  '[class*="login"]',
  '[aria-label*="login"]',
  '[aria-label*="Login"]'
];

/**
 * detectSessionTimeout checks for session timeout indicators on the page
 * 
 * @param page - Playwright Page object
 * @param params - Optional array of custom timeout indicators
 * @returns Tool result with detection status
 */
export async function detectSessionTimeout(page: Page, params: DetectSessionTimeoutParams = {}): Promise<ToolResult> {
  const startTime = Date.now();
  
  try {
    const { indicators = DEFAULT_TIMEOUT_INDICATORS } = params;

    const detectedIndicators: string[] = [];

    // Check each indicator
    for (const indicator of indicators) {
      try {
        // Check if element exists and is visible
        const element = await page.$(indicator);
        
        if (element) {
          const isVisible = await element.isVisible();
          
          if (isVisible) {
            detectedIndicators.push(indicator);
          }
        }
      } catch (error) {
        // Indicator might not exist, continue to next
        continue;
      }
    }

    // Check current URL for login-related paths
    const currentUrl = page.url().toLowerCase();
    const loginUrlPatterns = ['/login', '/signin', '/auth', '/authenticate'];
    const isLoginUrl = loginUrlPatterns.some(pattern => currentUrl.includes(pattern));

    if (isLoginUrl) {
      detectedIndicators.push(`URL contains login path: ${currentUrl}`);
    }

    const timeoutDetected = detectedIndicators.length > 0;

    const executionTimeMs = Date.now() - startTime;
    
    // Log tool execution
    // Requirement 13.3: Log tool name, parameters, execution time
    logger.toolExecution('detectSessionTimeout', params, executionTimeMs, {
      success: true,
      timeoutDetected,
      indicatorCount: detectedIndicators.length
    });

    return {
      success: true,
      result: {
        detected: timeoutDetected,
        indicators: timeoutDetected ? detectedIndicators : [],
        currentUrl: page.url(),
        message: timeoutDetected 
          ? 'Session timeout detected' 
          : 'No session timeout detected',
        timestamp: new Date().toISOString()
      }
    };
  } catch (error) {
    const executionTimeMs = Date.now() - startTime;
    
    // Log error
    logger.errorWithStack('detectSessionTimeout execution failed', error, undefined, {
      toolName: 'detectSessionTimeout',
      params,
      executionTimeMs
    });

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error during session timeout detection'
    };
  }
}
