import express, { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { Queue } from 'bullmq';
import { StateManager } from '../state/StateManager.js';

export function createTasksRouter(queue: Queue, stateManager: StateManager): Router {
  const router = express.Router();

  /**
   * POST /api/tasks
   * Create a new task and add it to the BullMQ queue
   * 
   * Request body:
   * {
   *   "task": "string (required)",
   *   "provider": "openai | claude | auto (optional, default: auto)"
   * }
   * 
   * Response (201):
   * {
   *   "threadId": "string (UUID)",
   *   "status": "queued"
   * }
   * 
   * Response (400):
   * {
   *   "error": "Invalid request body"
   * }
   * 
   * Response (500):
   * {
   *   "error": "Failed to create task"
   * }
   */
  router.post('/', async (req: Request, res: Response) => {
    const startTime = Date.now();
    
    try {
      const { task, provider } = req.body;

      // Validate request body
      if (!task || typeof task !== 'string' || task.trim() === '') {
        return res.status(400).json({ 
          error: 'Invalid request body: task description is required and must be a non-empty string' 
        });
      }

      // Generate unique Thread_ID using UUID v4
      const threadId = uuidv4();

      // Set provider to 'auto' if not provided
      const selectedProvider = provider || 'auto';

      // Validate provider value if provided
      const validProviders = ['openai', 'claude', 'auto'];
      if (!validProviders.includes(selectedProvider)) {
        return res.status(400).json({ 
          error: `Invalid provider: must be one of ${validProviders.join(', ')}` 
        });
      }

      // Create BullMQ job with task description, Thread_ID, provider
      const jobData = {
        threadId,
        taskDescription: task.trim(),
        provider: selectedProvider,
        createdAt: new Date().toISOString()
      };

      const jobOptions = {
        attempts: 3,
        backoff: {
          type: 'exponential' as const,
          delay: 2000
        },
        removeOnComplete: true,
        removeOnFail: false
      };

      // Add job to queue
      await queue.add('executeTask', jobData, jobOptions);

      // Log job creation
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Task job created',
        threadId,
        provider: selectedProvider,
        responseTime: Date.now() - startTime
      }));

      // Return Thread_ID and status "queued" within 500ms
      return res.status(201).json({
        threadId,
        status: 'queued'
      });
    } catch (error) {
      // Log error
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Failed to create task',
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined
      }));
      
      return res.status(500).json({ error: 'Failed to create task' });
    }
  });

  /**
   * GET /api/tasks/:threadId/result
   * Retrieve task result from Redis using Thread_ID
   * 
   * Requirements: 14.2, 14.3, 14.4
   * 
   * Response (200):
   * {
   *   "threadId": "string",
   *   "status": "completed | failed",
   *   "result": {
   *     "finalUrl": "string",
   *     "pageTitle": "string",
   *     "data": "any",
   *     "screenshotPath": "string | null"
   *   },
   *   "completedAt": "ISO8601 timestamp",
   *   "executionTimeMs": "number"
   * }
   * 
   * Response (404):
   * {
   *   "error": "Task not found"
   * }
   * 
   * Response (500):
   * {
   *   "error": "Failed to retrieve task result"
   * }
   */
  router.get('/:threadId/result', async (req: Request, res: Response) => {
    try {
      const { threadId } = req.params;

      // Validate threadId parameter
      if (!threadId || typeof threadId !== 'string' || threadId.trim() === '') {
        return res.status(400).json({ error: 'Invalid threadId parameter' });
      }

      // Retrieve task result from Redis using StateManager
      const key = `task:${threadId}:result`;
      const resultJson = await (stateManager as any).redis.get(key);

      // Return 404 if Thread_ID not found
      if (!resultJson) {
        return res.status(404).json({ error: 'Task not found' });
      }

      // Parse and return the result
      const taskResult = JSON.parse(resultJson);
      
      // Log result retrieval
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Task result retrieved',
        threadId
      }));
      
      // Return result with status, finalUrl, pageTitle, data, completedAt
      return res.status(200).json(taskResult);
    } catch (error) {
      // Log error
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Failed to retrieve task result',
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined
      }));
      
      return res.status(500).json({ error: 'Failed to retrieve task result' });
    }
  });

  return router;
}
