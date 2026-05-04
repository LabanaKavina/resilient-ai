/**
 * GracefulShutdown - Manages graceful shutdown of the application
 *
 * Handles:
 * - SIGTERM signal handling
 * - Waiting for active jobs to complete (max 30 seconds)
 * - Persisting state of running tasks on timeout
 * - Closing WebSocket connections with shutdown message
 * - Closing Redis connection after state persistence
 * - Closing all Playwright browser instances
 * - Exiting with status code 0
 *
 * Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7
 */

import { QueueManager } from '../queue/QueueManager.js';
import { WebSocketServer } from '../websocket/WebSocketServer.js';
import { BrowserManager } from '../browser/BrowserManager.js';
import { StateManager } from '../state/StateManager.js';
import { logger } from '../utils/logger.js';

/**
 * Configuration for graceful shutdown
 */
export interface ShutdownConfig {
  /** Maximum time to wait for active jobs to complete (ms) */
  shutdownTimeoutMs: number;
  /** Polling interval to check for active jobs (ms) */
  pollIntervalMs: number;
}

const DEFAULT_CONFIG: ShutdownConfig = {
  shutdownTimeoutMs: 30000,
  pollIntervalMs: 1000,
};

/**
 * GracefulShutdown orchestrates the orderly shutdown of all application components.
 */
export class GracefulShutdown {
  private queueManager: QueueManager;
  private webSocketServer: WebSocketServer;
  private browserManager: BrowserManager;
  private stateManager: StateManager;
  private config: ShutdownConfig;
  private isShuttingDown: boolean = false;

  constructor(
    queueManager: QueueManager,
    webSocketServer: WebSocketServer,
    browserManager: BrowserManager,
    stateManager: StateManager,
    config?: Partial<ShutdownConfig>
  ) {
    this.queueManager = queueManager;
    this.webSocketServer = webSocketServer;
    this.browserManager = browserManager;
    this.stateManager = stateManager;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Register the SIGTERM signal handler.
   * Requirement 15.1: Stop accepting new jobs when SIGTERM received
   */
  registerSignalHandlers(): void {
    process.on('SIGTERM', () => this.shutdown());
    process.on('SIGINT', () => this.shutdown());
    logger.info('Graceful shutdown signal handlers registered');
  }

  /**
   * Execute the full graceful shutdown sequence.
   *
   * 1. Stop accepting new jobs (Req 15.1)
   * 2. Wait for active jobs up to timeout (Req 15.2)
   * 3. Persist state of still-running tasks on timeout (Req 15.3)
   * 4. Close WebSocket connections with shutdown message (Req 15.4)
   * 5. Close all Playwright browser instances (Req 15.6)
   * 6. Close Redis connection after state persistence (Req 15.5)
   * 7. Exit with status code 0 (Req 15.7)
   */
  async shutdown(): Promise<void> {
    // Prevent multiple shutdown attempts
    if (this.isShuttingDown) {
      logger.warn('Shutdown already in progress, ignoring duplicate signal');
      return;
    }
    this.isShuttingDown = true;

    logger.info('SIGTERM received, starting graceful shutdown');

    try {
      // Step 1: Stop accepting new jobs
      // Requirement 15.1: Stop accepting new Jobs when SIGTERM received
      await this.stopAcceptingJobs();

      // Step 2: Wait for active jobs to complete (max 30 seconds)
      // Requirement 15.2: Wait for currently executing Jobs to complete for up to 30 seconds
      const allJobsCompleted = await this.waitForActiveJobs();

      // Step 3: If timeout expired, persist state of all running tasks
      // Requirement 15.3: Persist current state of all running tasks to Redis when timeout expires
      if (!allJobsCompleted) {
        await this.persistRunningTasksState();
      }

      // Step 4: Close queue and worker
      await this.closeQueue();

      // Step 5: Close WebSocket connections with shutdown message
      // Requirement 15.4: Close all WebSocket connections with "server_shutting_down" message
      await this.closeWebSocketConnections();

      // Step 6: Close all Playwright browser instances
      // Requirement 15.6: Close all Playwright browser instances
      await this.closeBrowserInstances();

      // Step 7: Close Redis connection after state persistence
      // Requirement 15.5: Close Redis connection after all state is persisted
      await this.closeRedisConnection();

      logger.info('Graceful shutdown complete');

      // Requirement 15.7: Exit with status code 0
      process.exit(0);
    } catch (error) {
      logger.errorWithStack('Error during graceful shutdown', error);
      process.exit(1);
    }
  }

  /**
   * Stop accepting new jobs by pausing the queue.
   * Requirement 15.1
   */
  private async stopAcceptingJobs(): Promise<void> {
    try {
      await this.queueManager.pause();
      logger.info('Stopped accepting new jobs');
    } catch (error) {
      logger.errorWithStack('Failed to pause queue during shutdown', error);
    }
  }

  /**
   * Wait for active jobs to complete, up to the configured timeout.
   * Requirement 15.2: Wait for up to 30 seconds
   *
   * @returns true if all jobs completed before timeout, false if timeout expired
   */
  private async waitForActiveJobs(): Promise<boolean> {
    const startTime = Date.now();
    const { shutdownTimeoutMs, pollIntervalMs } = this.config;

    try {
      let activeJobs = await this.queueManager.getActiveJobs();
      logger.info('Waiting for active jobs to complete', {
        activeJobCount: activeJobs.length,
        timeoutMs: shutdownTimeoutMs,
      });

      while (activeJobs.length > 0) {
        const elapsed = Date.now() - startTime;
        if (elapsed >= shutdownTimeoutMs) {
          logger.warn('Shutdown timeout reached, active jobs still running', {
            activeJobCount: activeJobs.length,
            elapsedMs: elapsed,
          });
          return false;
        }

        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
        activeJobs = await this.queueManager.getActiveJobs();
      }

      logger.info('All active jobs completed before timeout');
      return true;
    } catch (error) {
      logger.errorWithStack('Error while waiting for active jobs', error);
      return false;
    }
  }

  /**
   * Persist the current state of all running tasks to Redis.
   * Called when the shutdown timeout expires and jobs are still active.
   * Requirement 15.3
   */
  private async persistRunningTasksState(): Promise<void> {
    try {
      const runningTaskIds = await this.stateManager.getRunningTasks();
      logger.info('Persisting state for running tasks on shutdown timeout', {
        taskCount: runningTaskIds.length,
      });

      for (const threadId of runningTaskIds) {
        try {
          const state = await this.stateManager.getTaskState(threadId);
          if (state) {
            // Update status to paused so it can be recovered on restart
            state.status = 'paused';
            state.updatedAt = new Date().toISOString();

            // Save browser state if browser is still open
            const browserState = await this.browserManager.saveBrowserState(threadId);
            if (browserState) {
              state.browserState = browserState;
            }

            await this.stateManager.saveTaskState(threadId, state);
            logger.info('Persisted state for running task on shutdown', { threadId });
          }
        } catch (error) {
          logger.errorWithStack(
            `Failed to persist state for task ${threadId} during shutdown`,
            error,
            threadId
          );
        }
      }
    } catch (error) {
      logger.errorWithStack('Failed to persist running tasks state during shutdown', error);
    }
  }

  /**
   * Close the queue and worker.
   */
  private async closeQueue(): Promise<void> {
    try {
      await this.queueManager.close();
      logger.info('Queue and worker closed');
    } catch (error) {
      logger.errorWithStack('Failed to close queue during shutdown', error);
    }
  }

  /**
   * Close all WebSocket connections with a shutdown message.
   * Requirement 15.4
   */
  private async closeWebSocketConnections(): Promise<void> {
    try {
      await this.webSocketServer.close();
      logger.info('WebSocket connections closed with shutdown notification');
    } catch (error) {
      logger.errorWithStack('Failed to close WebSocket connections during shutdown', error);
    }
  }

  /**
   * Close all Playwright browser instances.
   * Requirement 15.6
   */
  private async closeBrowserInstances(): Promise<void> {
    try {
      const activeBrowsers = this.browserManager.getActiveBrowserCount();
      await this.browserManager.closeAll();
      logger.info('All browser instances closed', { closedCount: activeBrowsers });
    } catch (error) {
      logger.errorWithStack('Failed to close browser instances during shutdown', error);
    }
  }

  /**
   * Close the Redis connection.
   * Requirement 15.5: Close Redis connection after all state is persisted
   */
  private async closeRedisConnection(): Promise<void> {
    try {
      await this.stateManager.close();
      logger.info('Redis connection closed');
    } catch (error) {
      logger.errorWithStack('Failed to close Redis connection during shutdown', error);
    }
  }

  /**
   * Check if shutdown is in progress.
   */
  getIsShuttingDown(): boolean {
    return this.isShuttingDown;
  }
}
