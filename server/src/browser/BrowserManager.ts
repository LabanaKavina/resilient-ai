import { chromium, Browser, BrowserContext, Page } from 'playwright';

/**
 * Browser configuration for Playwright
 */
const browserConfig = {
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu'
  ]
};

/**
 * Browser state schema for persistence
 */
interface BrowserState {
  url: string;
  cookies: any[];
  localStorage: string;
}

/**
 * Browser instance data
 */
interface BrowserData {
  browser: Browser;
  context: BrowserContext;
  page: Page;
}

/**
 * BrowserManager handles browser lifecycle management for task execution
 * Manages browser instances per thread, state persistence, and cleanup
 */
export class BrowserManager {
  private browsers: Map<string, BrowserData>;

  constructor() {
    this.browsers = new Map();
  }

  /**
   * Launch a new browser instance for a specific thread
   * @param threadId - Unique identifier for the task thread
   * @returns Playwright Page object for browser automation
   */
  async launchBrowser(threadId: string): Promise<Page> {
    // Check if browser already exists for this thread
    if (this.browsers.has(threadId)) {
      const browserData = this.browsers.get(threadId)!;
      return browserData.page;
    }

    // Launch new browser with configuration
    const browser = await chromium.launch(browserConfig);
    
    // Create browser context with viewport and user agent
    const context = await browser.newContext({
      viewport: {
        width: 1920,
        height: 1080
      },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    });

    // Set default timeout
    context.setDefaultTimeout(30000);

    // Create new page
    const page = await context.newPage();

    // Store browser data
    this.browsers.set(threadId, { browser, context, page });

    return page;
  }

  /**
   * Close browser instance for a specific thread
   * @param threadId - Unique identifier for the task thread
   */
  async closeBrowser(threadId: string): Promise<void> {
    const browserData = this.browsers.get(threadId);
    
    if (browserData) {
      try {
        await browserData.browser.close();
      } catch (error) {
        console.error(`Error closing browser for thread ${threadId}:`, error);
      } finally {
        this.browsers.delete(threadId);
      }
    }
  }

  /**
   * Save current browser state for recovery
   * @param threadId - Unique identifier for the task thread
   * @returns Browser state object with URL, cookies, and localStorage
   */
  async saveBrowserState(threadId: string): Promise<BrowserState | null> {
    const browserData = this.browsers.get(threadId);
    
    if (!browserData) {
      return null;
    }

    try {
      const { context, page } = browserData;

      // Get current URL
      const url = page.url();

      // Get cookies
      const cookies = await context.cookies();

      // Get localStorage
      const localStorage = await page.evaluate(() => {
        return JSON.stringify((window as Window).localStorage);
      });

      return {
        url,
        cookies,
        localStorage
      };
    } catch (error) {
      console.error(`Error saving browser state for thread ${threadId}:`, error);
      return null;
    }
  }

  /**
   * Restore browser state from saved state
   * @param threadId - Unique identifier for the task thread
   * @param state - Browser state to restore
   */
  async restoreBrowserState(threadId: string, state: BrowserState): Promise<void> {
    const browserData = this.browsers.get(threadId);
    
    if (!browserData) {
      throw new Error(`No browser instance found for thread ${threadId}`);
    }

    try {
      const { context, page } = browserData;

      // Restore cookies
      if (state.cookies && state.cookies.length > 0) {
        await context.addCookies(state.cookies);
      }

      // Navigate to saved URL
      if (state.url && state.url !== 'about:blank') {
        await page.goto(state.url, { waitUntil: 'domcontentloaded' });
      }

      // Restore localStorage
      if (state.localStorage) {
        await page.evaluate((ls) => {
          try {
            const data = JSON.parse(ls);
            for (const [key, value] of Object.entries(data)) {
              (window as Window).localStorage.setItem(key, value as string);
            }
          } catch (error) {
            console.error('Error restoring localStorage:', error);
          }
        }, state.localStorage);
      }
    } catch (error) {
      console.error(`Error restoring browser state for thread ${threadId}:`, error);
      throw error;
    }
  }

  /**
   * Get page instance for a specific thread
   * @param threadId - Unique identifier for the task thread
   * @returns Playwright Page object or null if not found
   */
  getPage(threadId: string): Page | null {
    const browserData = this.browsers.get(threadId);
    return browserData ? browserData.page : null;
  }

  /**
   * Close all browser instances (used during shutdown)
   */
  async closeAll(): Promise<void> {
    const closePromises = Array.from(this.browsers.keys()).map(threadId =>
      this.closeBrowser(threadId)
    );
    await Promise.all(closePromises);
  }

  /**
   * Get count of active browser instances
   */
  getActiveBrowserCount(): number {
    return this.browsers.size;
  }
}
