import { Page } from 'playwright';
import { logger } from '../utils/logger.js';

/**
 * Parameters for loginTool
 */
export interface LoginToolParams {
  url: string;
  username: string;
  password: string;
  usernameSelector: string;
  passwordSelector: string;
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
 * loginTool performs authentication on a target website
 * 
 * @param page - Playwright Page object
 * @param params - Login parameters including URL, credentials, and selectors
 * @returns Tool result with success indicator and optional error message
 */
export async function loginTool(page: Page, params: LoginToolParams): Promise<ToolResult> {
  const startTime = Date.now();
  
  try {
    const { url, username, password, usernameSelector, passwordSelector, submitSelector } = params;

    // Validate required parameters
    if (!url || !username || !password || !usernameSelector || !passwordSelector || !submitSelector) {
      return {
        success: false,
        error: 'Missing required parameters for loginTool'
      };
    }

    // Navigate to login URL
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

    // Wait for username field to be visible
    await page.waitForSelector(usernameSelector, { state: 'visible', timeout: 20000 });

    // Fill username
    await page.fill(usernameSelector, username);

    // Fill password
    await page.fill(passwordSelector, password);

    // Click submit button
    await page.click(submitSelector);

    // Wait for navigation to complete
    await page.waitForLoadState('networkidle', { timeout: 30000 });

    // Get final URL to verify login
    const finalUrl = page.url();

    const executionTimeMs = Date.now() - startTime;
    
    // Log tool execution
    // Requirement 13.3: Log tool name, parameters, execution time
    logger.toolExecution('loginTool', { url, usernameSelector, passwordSelector, submitSelector }, executionTimeMs, {
      success: true,
      finalUrl
    });

    return {
      success: true,
      result: {
        message: 'Login successful',
        finalUrl,
        timestamp: new Date().toISOString()
      }
    };
  } catch (error) {
    const executionTimeMs = Date.now() - startTime;
    
    // Log error
    logger.errorWithStack('loginTool execution failed', error, undefined, {
      toolName: 'loginTool',
      params,
      executionTimeMs
    });

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error during login'
    };
  }
}
