/**
 * StateManager Class
 * Manages task state persistence and retrieval using Redis
 * 
 * Requirements: 5.1, 5.2, 5.3, 5.4, 5.6, 14.1, 14.5
 */

import Redis from 'ioredis';
import { TaskState, TaskResult, StepStatus } from '../types/TaskState.js';
import { logger } from '../utils/logger.js';

export class StateManager {
  private redis: Redis;
  
  // TTL constants (in seconds)
  private readonly TASK_STATE_TTL = 24 * 60 * 60; // 24 hours
  private readonly TASK_RESULT_TTL = 7 * 24 * 60 * 60; // 7 days
  
  /**
   * Constructor accepting Redis connection URL
   * @param redisUrl - Redis connection URL (e.g., redis://localhost:6379)
   */
  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times: number) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
      reconnectOnError: (err: Error) => {
        const targetError = 'READONLY';
        if (err.message.includes(targetError)) {
          // Reconnect on READONLY errors
          return true;
        }
        return false;
      }
    });
    
    // Handle connection events
    this.redis.on('error', (err: Error) => {
      logger.errorWithStack('Redis connection error', err);
    });
    
    this.redis.on('connect', () => {
      logger.info('Redis connected successfully');
    });
  }
  
  /**
   * Save complete task state to Redis
   * Requirement 5.1: Persist current step index
   * Requirement 5.2: Update last successful action
   * Requirement 5.3: Store task status
   * Requirement 5.6: Store with 24-hour TTL
   * 
   * @param threadId - Unique task identifier
   * @param state - Complete task state object
   * @returns Promise<boolean> - Success indicator
   */
  async saveTaskState(threadId: string, state: TaskState): Promise<boolean> {
    try {
      const key = `task:${threadId}:state`;
      const stateJson = JSON.stringify(state);
      
      // Set the state with TTL
      await this.redis.setex(key, this.TASK_STATE_TTL, stateJson);
      
      // Log state change
      // Requirement 13.5: Log all state changes persisted to Redis
      logger.stateChange(threadId, 'task_state_saved', {
        status: state.status,
        currentStepIndex: state.currentStepIndex,
        lastSuccessfulStepIndex: state.lastSuccessfulStepIndex,
        totalSteps: state.steps.length
      });
      
      return true;
    } catch (error) {
      logger.errorWithStack(`Failed to save task state for ${threadId}`, error, threadId);
      return false;
    }
  }
  
  /**
   * Retrieve task state from Redis
   * Requirement 5.4: Query Redis for task state
   * Requirement 14.1: Retrieve state for recovery
   * 
   * @param threadId - Unique task identifier
   * @returns Promise<TaskState | null> - Task state or null if not found
   */
  async getTaskState(threadId: string): Promise<TaskState | null> {
    try {
      const key = `task:${threadId}:state`;
      const stateJson = await this.redis.get(key);
      
      if (!stateJson) {
        return null;
      }
      
      const state = JSON.parse(stateJson) as TaskState;
      return state;
    } catch (error) {
      logger.errorWithStack(`Failed to get task state for ${threadId}`, error, threadId);
      return null;
    }
  }
  
  /**
   * Update progress of a specific step
   * Requirement 5.1: Persist current step index
   * Requirement 5.2: Update last successful action
   * 
   * @param threadId - Unique task identifier
   * @param stepIndex - Index of the step to update
   * @param status - New status for the step
   * @returns Promise<boolean> - Success indicator
   */
  async updateStepProgress(
    threadId: string, 
    stepIndex: number, 
    status: StepStatus
  ): Promise<boolean> {
    try {
      // Get current state
      const state = await this.getTaskState(threadId);
      
      if (!state) {
        logger.error(`Task state not found for ${threadId}`, { threadId, stepIndex, status });
        return false;
      }
      
      // Update step status
      if (state.steps[stepIndex]) {
        state.steps[stepIndex].status = status;
        state.steps[stepIndex].executedAt = new Date().toISOString();
        
        // Update current step index
        state.currentStepIndex = stepIndex;
        
        // Update last successful step index if step completed
        if (status === 'completed') {
          state.lastSuccessfulStepIndex = stepIndex;
        }
        
        // Update timestamp
        state.updatedAt = new Date().toISOString();
        
        // Save updated state
        const saved = await this.saveTaskState(threadId, state);
        
        if (saved) {
          // Log state change
          // Requirement 13.5: Log all state changes persisted to Redis
          logger.stateChange(threadId, 'step_progress_updated', {
            stepIndex,
            status,
            currentStepIndex: state.currentStepIndex,
            lastSuccessfulStepIndex: state.lastSuccessfulStepIndex
          });
        }
        
        return saved;
      }
      
      return false;
    } catch (error) {
      logger.errorWithStack(`Failed to update step progress for ${threadId}`, error, threadId, {
        stepIndex,
        status
      });
      return false;
    }
  }
  
  /**
   * Save final task result to Redis
   * Requirement 14.1: Store final result
   * Requirement 14.5: Store with 7-day TTL
   * 
   * @param threadId - Unique task identifier
   * @param result - Final task result
   * @returns Promise<boolean> - Success indicator
   */
  async saveTaskResult(threadId: string, result: TaskResult): Promise<boolean> {
    try {
      const key = `task:${threadId}:result`;
      const resultJson = JSON.stringify(result);
      
      // Set the result with 7-day TTL
      await this.redis.setex(key, this.TASK_RESULT_TTL, resultJson);
      
      // Log state change
      // Requirement 13.5: Log all state changes persisted to Redis
      logger.stateChange(threadId, 'task_result_saved', {
        status: result.status,
        executionTimeMs: result.executionTimeMs
      });
      
      return true;
    } catch (error) {
      logger.errorWithStack(`Failed to save task result for ${threadId}`, error, threadId);
      return false;
    }
  }
  
  /**
   * Get all running tasks for recovery
   * Requirement 5.4: Query Redis for running tasks on restart
   * 
   * @returns Promise<string[]> - Array of thread IDs with status "running"
   */
  async getRunningTasks(): Promise<string[]> {
    try {
      const pattern = 'task:*:state';
      const keys = await this.redis.keys(pattern);
      
      const runningTasks: string[] = [];
      
      for (const key of keys) {
        const stateJson = await this.redis.get(key);
        if (stateJson) {
          const state = JSON.parse(stateJson) as TaskState;
          if (state.status === 'running') {
            runningTasks.push(state.threadId);
          }
        }
      }
      
      return runningTasks;
    } catch (error) {
      logger.errorWithStack('Failed to get running tasks', error);
      return [];
    }
  }
  
  /**
   * Get the last successful step index for a task
   * Requirement 5.4: Retrieve last successful step for recovery
   * 
   * @param threadId - Unique task identifier
   * @returns Promise<number | null> - Last successful step index or null
   */
  async getLastSuccessfulStep(threadId: string): Promise<number | null> {
    try {
      const state = await this.getTaskState(threadId);
      
      if (!state) {
        return null;
      }
      
      return state.lastSuccessfulStepIndex;
    } catch (error) {
      logger.errorWithStack(`Failed to get last successful step for ${threadId}`, error, threadId);
      return null;
    }
  }
  
  /**
   * Close Redis connection
   * Used during graceful shutdown
   */
  async close(): Promise<void> {
    await this.redis.quit();
  }
  
  /**
   * Check if Redis connection is healthy
   * @returns Promise<boolean> - Connection health status
   */
  async isHealthy(): Promise<boolean> {
    try {
      await this.redis.ping();
      return true;
    } catch (error) {
      return false;
    }
  }
}
