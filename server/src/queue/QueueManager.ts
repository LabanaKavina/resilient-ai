/**
 * QueueManager - Manages BullMQ queue and worker for task processing
 * 
 * Handles:
 * - Queue initialization with Redis connection
 * - Worker setup for job processing
 * - Job cleanup logic
 * - Recovery on startup
 * 
 * Requirements: 5.4, 5.5, 7.1, 7.3, 7.4, 7.5, 7.6, 7.7
 */

import { Queue, Worker, Job } from 'bullmq';
import { StateManager } from '../state/StateManager.js';
import { AgentController } from '../agent/AgentController.js';

/**
 * Job data structure for BullMQ
 */
export interface TaskJobData {
  threadId: string;
  taskDescription: string;
  provider: 'openai' | 'claude' | 'auto';
  createdAt: string;
}

/**
 * WebSocket server interface for event emission
 */
interface WebSocketServer {
  emit(event: string, data: any): void;
}

/**
 * QueueManager manages the BullMQ queue and worker lifecycle
 */
export class QueueManager {
  private queue: Queue;
  private worker: Worker;
  private stateManager: StateManager;
  private agentController: AgentController;
  private wsServer: WebSocketServer | null;
  private redisUrl: string;

  /**
   * Constructor
   * 
   * @param redisUrl - Redis connection URL
   * @param stateManager - State manager instance
   * @param agentController - Agent controller instance
   * @param wsServer - WebSocket server for real-time events (optional)
   */
  constructor(
    redisUrl: string,
    stateManager: StateManager,
    agentController: AgentController,
    wsServer?: WebSocketServer
  ) {
    this.redisUrl = redisUrl;
    this.stateManager = stateManager;
    this.agentController = agentController;
    this.wsServer = wsServer || null;

    // Parse Redis URL
    const redisConfig = this.parseRedisUrl(redisUrl);

    // Initialize BullMQ queue
    // Requirement 7.1: Initialize BullMQ queue on startup
    this.queue = new Queue('tasks', {
      connection: redisConfig,
      defaultJobOptions: {
        // Requirement 7.3: Configure retry with 3 attempts and exponential backoff
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000 // base 2000ms
        },
        // Requirement 7.5: Remove completed jobs from queue
        removeOnComplete: true,
        // Requirement 7.6: Keep failed jobs in failed jobs list
        removeOnFail: false
      }
    });

    // Initialize BullMQ worker
    // Requirement 7.7: Process jobs concurrently with max concurrency of 5
    this.worker = new Worker(
      'tasks',
      async (job: Job<TaskJobData>) => {
        return await this.processJob(job);
      },
      {
        connection: redisConfig,
        concurrency: 5 // max 5 concurrent jobs
      }
    );

    // Set up worker event listeners
    this.setupWorkerListeners();

    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      message: 'QueueManager initialized',
      queueName: 'tasks',
      maxConcurrency: 5
    }));
  }

  /**
   * Parse Redis URL into connection config
   * 
   * @param url - Redis connection URL
   * @returns Redis connection config
   */
  private parseRedisUrl(url: string): { host: string; port: number } {
    try {
      const parsed = new URL(url);
      return {
        host: parsed.hostname,
        port: parseInt(parsed.port || '6379')
      };
    } catch (error) {
      // Fallback to localhost if URL parsing fails
      console.warn(`Failed to parse Redis URL: ${url}, using localhost:6379`);
      return {
        host: 'localhost',
        port: 6379
      };
    }
  }

  /**
   * Process a job from the queue
   * Requirement 7.4: Invoke AgentController with job data
   * 
   * @param job - BullMQ job
   * @returns Job result
   */
  private async processJob(job: Job<TaskJobData>): Promise<any> {
    const { threadId, taskDescription, provider } = job.data;

    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      message: 'Processing job',
      jobId: job.id,
      threadId,
      provider,
      attemptsMade: job.attemptsMade
    }));

    try {
      // Invoke AgentController.executeTask with job data
      const result = await this.agentController.executeTask(
        threadId,
        taskDescription,
        provider
      );

      if (result.status === 'failed') {
        console.error(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          message: 'Task execution failed',
          jobId: job.id,
          threadId,
          error: result.error
        }));
      }

      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Job completed',
        jobId: job.id,
        threadId,
        status: result.status
      }));

      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Job processing failed',
        jobId: job.id,
        threadId,
        error: errorMessage,
        stack: error instanceof Error ? error.stack : undefined,
        attemptsMade: job.attemptsMade
      }));

      // Re-throw error to trigger BullMQ retry mechanism
      throw error;
    }
  }

  /**
   * Set up worker event listeners for job lifecycle
   */
  private setupWorkerListeners(): void {
    // Job completed successfully
    // Requirement 7.5: Completed jobs are automatically removed (removeOnComplete: true)
    this.worker.on('completed', (job: Job<TaskJobData>) => {
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Job completed successfully - will be removed from queue',
        jobId: job.id,
        threadId: job.data.threadId,
        cleanup: 'auto-removed'
      }));
    });

    // Job failed after all retries
    // Requirement 7.6: Failed jobs are kept in failed jobs list (removeOnFail: false)
    this.worker.on('failed', (job: Job<TaskJobData> | undefined, error: Error) => {
      if (job) {
        console.error(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          message: 'Job failed after all retries - moved to failed jobs list',
          jobId: job.id,
          threadId: job.data.threadId,
          error: error.message,
          attemptsMade: job.attemptsMade,
          cleanup: 'kept-in-failed-list'
        }));
      }
    });

    // Worker error
    this.worker.on('error', (error: Error) => {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Worker error',
        error: error.message,
        stack: error.stack
      }));
    });
  }

  /**
   * Recover running tasks on startup
   * Requirement 5.4: Query Redis for tasks with status "running" on restart
   * Requirement 5.5: Re-queue running tasks for processing
   * 
   * @returns Number of tasks recovered
   */
  async recoverRunningTasks(): Promise<number> {
    try {
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Starting recovery of running tasks'
      }));

      // Query Redis for all running tasks
      const runningTaskIds = await this.stateManager.getRunningTasks();

      if (runningTaskIds.length === 0) {
        console.log(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'info',
          message: 'No running tasks found for recovery'
        }));
        return 0;
      }

      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Found running tasks for recovery',
        count: runningTaskIds.length,
        threadIds: runningTaskIds
      }));

      // Re-queue each running task
      let recoveredCount = 0;
      for (const threadId of runningTaskIds) {
        try {
          // Get task state to retrieve original task description and provider
          const taskState = await this.stateManager.getTaskState(threadId);

          if (!taskState) {
            console.warn(JSON.stringify({
              timestamp: new Date().toISOString(),
              level: 'warn',
              message: 'Task state not found for running task',
              threadId
            }));
            continue;
          }

          // Create job data for re-queuing
          const jobData: TaskJobData = {
            threadId,
            taskDescription: taskState.taskDescription,
            provider: taskState.provider,
            createdAt: taskState.createdAt
          };

          // Add job to queue for recovery
          await this.queue.add('executeTask', jobData, {
            attempts: 3,
            backoff: {
              type: 'exponential',
              delay: 2000
            },
            removeOnComplete: true,
            removeOnFail: false
          });

          console.log(JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'info',
            message: 'Task re-queued for recovery',
            threadId
          }));

          recoveredCount++;
        } catch (error) {
          console.error(JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'error',
            message: 'Failed to re-queue task',
            threadId,
            error: error instanceof Error ? error.message : String(error)
          }));
        }
      }

      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Recovery completed',
        totalFound: runningTaskIds.length,
        recovered: recoveredCount
      }));

      return recoveredCount;
    } catch (error) {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Recovery process failed',
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined
      }));
      return 0;
    }
  }

  /**
   * Get the queue instance
   * 
   * @returns BullMQ queue instance
   */
  getQueue(): Queue {
    return this.queue;
  }

  /**
   * Get the worker instance
   * 
   * @returns BullMQ worker instance
   */
  getWorker(): Worker {
    return this.worker;
  }

  /**
   * Close queue and worker connections
   * Used during graceful shutdown
   */
  async close(): Promise<void> {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      message: 'Closing QueueManager'
    }));

    await this.worker.close();
    await this.queue.close();

    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      message: 'QueueManager closed'
    }));
  }

  /**
   * Pause the queue (stop accepting new jobs)
   */
  async pause(): Promise<void> {
    await this.queue.pause();
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      message: 'Queue paused'
    }));
  }

  /**
   * Resume the queue
   */
  async resume(): Promise<void> {
    await this.queue.resume();
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      message: 'Queue resumed'
    }));
  }

  /**
   * Get active jobs
   * 
   * @returns Array of active jobs
   */
  async getActiveJobs(): Promise<Job[]> {
    return await this.queue.getActive();
  }

  /**
   * Get failed jobs
   * Requirement 7.6: Failed jobs are kept in failed jobs list
   * 
   * @returns Array of failed jobs
   */
  async getFailedJobs(): Promise<Job[]> {
    return await this.queue.getFailed();
  }

  /**
   * Get completed jobs count
   * Note: Completed jobs are automatically removed (removeOnComplete: true)
   * This returns the count of jobs that were completed
   * 
   * @returns Count of completed jobs
   */
  async getCompletedCount(): Promise<number> {
    const completed = await this.queue.getCompleted();
    return completed.length;
  }

  /**
   * Clean up old failed jobs
   * Removes failed jobs older than the specified age
   * 
   * @param maxAge - Maximum age in milliseconds (default: 7 days)
   * @returns Number of jobs cleaned up
   */
  async cleanupFailedJobs(maxAge: number = 7 * 24 * 60 * 60 * 1000): Promise<number> {
    try {
      const failedJobs = await this.queue.getFailed();
      const now = Date.now();
      let cleanedCount = 0;

      for (const job of failedJobs) {
        const jobAge = now - (job.finishedOn || job.processedOn || job.timestamp);
        
        if (jobAge > maxAge) {
          await job.remove();
          cleanedCount++;
          
          console.log(JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'info',
            message: 'Cleaned up old failed job',
            jobId: job.id,
            threadId: job.data.threadId,
            age: jobAge
          }));
        }
      }

      if (cleanedCount > 0) {
        console.log(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'info',
          message: 'Failed jobs cleanup completed',
          cleanedCount,
          totalFailed: failedJobs.length
        }));
      }

      return cleanedCount;
    } catch (error) {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Failed jobs cleanup error',
        error: error instanceof Error ? error.message : String(error)
      }));
      return 0;
    }
  }

  /**
   * Retry a failed job
   * Moves a failed job back to the queue for reprocessing
   * 
   * @param jobId - ID of the failed job to retry
   * @returns Success status
   */
  async retryFailedJob(jobId: string): Promise<boolean> {
    try {
      const job = await this.queue.getJob(jobId);
      
      if (!job) {
        console.warn(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'warn',
          message: 'Job not found for retry',
          jobId
        }));
        return false;
      }

      // Retry the job
      await job.retry();

      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Failed job retried',
        jobId,
        threadId: job.data.threadId
      }));

      return true;
    } catch (error) {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Failed to retry job',
        jobId,
        error: error instanceof Error ? error.message : String(error)
      }));
      return false;
    }
  }

  /**
   * Remove a specific failed job
   * 
   * @param jobId - ID of the failed job to remove
   * @returns Success status
   */
  async removeFailedJob(jobId: string): Promise<boolean> {
    try {
      const job = await this.queue.getJob(jobId);
      
      if (!job) {
        console.warn(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'warn',
          message: 'Job not found for removal',
          jobId
        }));
        return false;
      }

      await job.remove();

      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Failed job removed',
        jobId,
        threadId: job.data.threadId
      }));

      return true;
    } catch (error) {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Failed to remove job',
        jobId,
        error: error instanceof Error ? error.message : String(error)
      }));
      return false;
    }
  }
}
