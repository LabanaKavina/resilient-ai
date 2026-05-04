import Redis from 'ioredis';

/**
 * StateManager handles all Redis-based state persistence for the Resilient Automation Agent.
 * It manages task state, step progress, and task results with appropriate TTL configurations.
 * 
 * Requirements: 5.1, 5.2, 5.3, 5.4, 5.6, 14.1, 14.5
 */
class StateManager {
  /**
   * Creates a new StateManager instance
   * @param {string} redisUrl - Redis connection URL (e.g., 'redis://localhost:6379')
   */
  constructor(redisUrl) {
    if (!redisUrl) {
      throw new Error('Redis URL is required');
    }
    
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      }
    });
    
    // TTL constants (in seconds)
    this.TASK_STATE_TTL = 24 * 60 * 60; // 24 hours
    this.TASK_RESULT_TTL = 7 * 24 * 60 * 60; // 7 days
    
    // Handle Redis connection events
    this.redis.on('error', (err) => {
      console.error('Redis connection error:', err);
    });
    
    this.redis.on('connect', () => {
      console.log('Redis connected successfully');
    });
  }
  
  /**
   * Saves complete task state to Redis
   * @param {string} threadId - Unique task identifier
   * @param {Object} state - Task state object containing all task information
   * @returns {Promise<boolean>} - True if save was successful
   * 
   * Requirements: 5.1, 5.2, 5.3, 14.1
   */
  async saveTaskState(threadId, state) {
    try {
      if (!threadId) {
        throw new Error('Thread ID is required');
      }
      
      if (!state) {
        throw new Error('State object is required');
      }
      
      const key = `task:${threadId}:state`;
      const stateJson = JSON.stringify(state);
      
      // Save state with TTL of 24 hours
      await this.redis.setex(key, this.TASK_STATE_TTL, stateJson);
      
      return true;
    } catch (error) {
      console.error(`Failed to save task state for ${threadId}:`, error);
      return false;
    }
  }
  
  /**
   * Retrieves task state from Redis
   * @param {string} threadId - Unique task identifier
   * @returns {Promise<Object|null>} - Task state object or null if not found
   * 
   * Requirements: 5.2, 5.3, 14.1
   */
  async getTaskState(threadId) {
    try {
      if (!threadId) {
        throw new Error('Thread ID is required');
      }
      
      const key = `task:${threadId}:state`;
      const stateJson = await this.redis.get(key);
      
      if (!stateJson) {
        return null;
      }
      
      return JSON.parse(stateJson);
    } catch (error) {
      console.error(`Failed to get task state for ${threadId}:`, error);
      return null;
    }
  }
  
  /**
   * Updates the progress status of a specific step
   * @param {string} threadId - Unique task identifier
   * @param {number} stepIndex - Index of the step to update
   * @param {string} status - New status ('pending' | 'executing' | 'completed' | 'failed')
   * @returns {Promise<boolean>} - True if update was successful
   * 
   * Requirements: 5.1, 5.3
   */
  async updateStepProgress(threadId, stepIndex, status) {
    try {
      if (!threadId) {
        throw new Error('Thread ID is required');
      }
      
      if (typeof stepIndex !== 'number') {
        throw new Error('Step index must be a number');
      }
      
      if (!status) {
        throw new Error('Status is required');
      }
      
      // Get current state
      const state = await this.getTaskState(threadId);
      
      if (!state) {
        console.error(`Task state not found for ${threadId}`);
        return false;
      }
      
      // Update step status
      if (state.steps && state.steps[stepIndex]) {
        state.steps[stepIndex].status = status;
        
        if (status === 'executing') {
          state.steps[stepIndex].executedAt = new Date().toISOString();
        }
        
        if (status === 'completed') {
          state.lastSuccessfulStepIndex = stepIndex;
        }
        
        state.currentStepIndex = stepIndex;
        state.updatedAt = new Date().toISOString();
        
        // Save updated state
        return await this.saveTaskState(threadId, state);
      }
      
      console.error(`Step ${stepIndex} not found in task ${threadId}`);
      return false;
    } catch (error) {
      console.error(`Failed to update step progress for ${threadId}:`, error);
      return false;
    }
  }
  
  /**
   * Saves the final result of a completed task
   * @param {string} threadId - Unique task identifier
   * @param {Object} result - Task result object
   * @returns {Promise<boolean>} - True if save was successful
   * 
   * Requirements: 5.4, 14.1, 14.5
   */
  async saveTaskResult(threadId, result) {
    try {
      if (!threadId) {
        throw new Error('Thread ID is required');
      }
      
      if (!result) {
        throw new Error('Result object is required');
      }
      
      const key = `task:${threadId}:result`;
      const resultJson = JSON.stringify(result);
      
      // Save result with TTL of 7 days
      await this.redis.setex(key, this.TASK_RESULT_TTL, resultJson);
      
      return true;
    } catch (error) {
      console.error(`Failed to save task result for ${threadId}:`, error);
      return false;
    }
  }
  
  /**
   * Retrieves all tasks that are currently in "running" status
   * Used for recovery after system restart
   * @returns {Promise<string[]>} - Array of thread IDs for running tasks
   * 
   * Requirements: 5.4, 5.5
   */
  async getRunningTasks() {
    try {
      const pattern = 'task:*:state';
      const keys = [];
      const runningThreadIds = [];
      
      // Use SCAN to iterate through keys (more efficient than KEYS)
      let cursor = '0';
      do {
        const [nextCursor, foundKeys] = await this.redis.scan(
          cursor,
          'MATCH',
          pattern,
          'COUNT',
          100
        );
        cursor = nextCursor;
        keys.push(...foundKeys);
      } while (cursor !== '0');
      
      // Check each key for running status
      for (const key of keys) {
        const stateJson = await this.redis.get(key);
        if (stateJson) {
          const state = JSON.parse(stateJson);
          if (state.status === 'running') {
            runningThreadIds.push(state.threadId);
          }
        }
      }
      
      return runningThreadIds;
    } catch (error) {
      console.error('Failed to get running tasks:', error);
      return [];
    }
  }
  
  /**
   * Gets the index of the last successfully completed step for a task
   * Used for task resumption after failure or crash
   * @param {string} threadId - Unique task identifier
   * @returns {Promise<number|null>} - Index of last successful step or null if none
   * 
   * Requirements: 5.4, 5.7
   */
  async getLastSuccessfulStep(threadId) {
    try {
      if (!threadId) {
        throw new Error('Thread ID is required');
      }
      
      const state = await this.getTaskState(threadId);
      
      if (!state) {
        return null;
      }
      
      // Return lastSuccessfulStepIndex if it exists, otherwise null
      return state.lastSuccessfulStepIndex !== undefined 
        ? state.lastSuccessfulStepIndex 
        : null;
    } catch (error) {
      console.error(`Failed to get last successful step for ${threadId}:`, error);
      return null;
    }
  }
  
  /**
   * Closes the Redis connection
   * Should be called during graceful shutdown
   */
  async close() {
    try {
      await this.redis.quit();
      console.log('Redis connection closed');
    } catch (error) {
      console.error('Error closing Redis connection:', error);
    }
  }
}

export default StateManager;
