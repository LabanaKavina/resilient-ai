/**
 * Main server entry point
 * Initializes Express server, BullMQ queue, and API endpoints
 * 
 * Requirements: 1.1, 1.2, 1.3, 1.4, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7
 */

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { StateManager } from './state/StateManager.js';
import { LLMClient } from './llm/LLMClient.js';
import { BrowserManager } from './browser/BrowserManager.js';
import { AgentController } from './agent/AgentController.js';
import { QueueManager } from './queue/QueueManager.js';
import { createTasksRouter } from './routes/tasks.js';
import { WebSocketServer } from './websocket/index.js';
import { GracefulShutdown } from './shutdown/index.js';
import { logger } from './utils/logger.js';
import { loadConfig, validateConfig, getConfiguredProviders } from './config/index.js';

// Load environment variables
dotenv.config();

// Load and validate configuration
// Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7
const config = loadConfig();
const validation = validateConfig(config);

if (!validation.valid) {
  for (const error of validation.errors) {
    logger.error(`Configuration error: ${error}`);
  }
  logger.error('Server failed to start due to missing required configuration');
  process.exit(1);
}

const configuredProviders = getConfiguredProviders(config);
logger.info('Configuration loaded', {
  port: config.port,
  websocketPort: config.websocketPort,
  redisUrl: config.redisUrl.replace(/\/\/.*@/, '//***@'), // mask credentials
  nodeEnv: config.nodeEnv,
  logLevel: config.logLevel,
  maxConcurrency: config.maxConcurrency,
  browserHeadless: config.browserHeadless,
  providers: configuredProviders,
});

const PORT = config.port;
const WEBSOCKET_PORT = config.websocketPort;
const REDIS_URL = config.redisUrl;

const app = express();

// Initialize core components
const stateManager = new StateManager(REDIS_URL);
const llmClient = new LLMClient(config.openaiApiKey, config.anthropicApiKey);
const browserManager = new BrowserManager();

// Create HTTP server for Socket.IO attachment
const httpServer = createServer(app);

// Initialize WebSocket server
const webSocketServer = new WebSocketServer(WEBSOCKET_PORT);
const io = webSocketServer.initialize(httpServer);

// Initialize AgentController with WebSocket server for event emission
const agentController = new AgentController(stateManager, llmClient, browserManager, webSocketServer);

// Initialize QueueManager with all dependencies
const queueManager = new QueueManager(REDIS_URL, stateManager, agentController);

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging middleware
// Requirement 13.1: Log all incoming requests with timestamp, method, path
app.use((req: Request, res: Response, next: NextFunction) => {
  logger.httpRequest(req.method, req.path, {
    query: req.query,
    ip: req.ip,
    userAgent: req.get('user-agent')
  });
  next();
});

// Mount task routes with queue from QueueManager
app.use('/api/tasks', createTasksRouter(queueManager.getQueue(), stateManager));

/**
 * GET /api/health
 * Health check endpoint
 * 
 * Requirements:
 * - 10.7: Health endpoint for monitoring
 * 
 * Checks:
 * - Redis connectivity
 * - BullMQ queue status
 * - LLM provider API keys configured
 */
app.get('/api/health', async (req: Request, res: Response) => {
  try {
    // Check Redis connectivity
    const redisHealthy = await stateManager.isHealthy();
    const redisStatus = redisHealthy ? 'connected' : 'disconnected';
    
    // Check BullMQ queue status
    let queueStatus = 'inactive';
    try {
      // Check if queue is paused or active
      const isPaused = await queueManager.getQueue().isPaused();
      queueStatus = isPaused ? 'paused' : 'active';
    } catch (error) {
      queueStatus = 'error';
    }
    
    // Check which LLM provider API keys are configured
    const providers = getConfiguredProviders(config);
    
    // Determine overall health status
    const isHealthy = redisHealthy && queueStatus === 'active' && providers.length > 0;
    const overallStatus = isHealthy ? 'healthy' : 'unhealthy';
    
    // Log health check
    logger.info('Health check performed', {
      status: overallStatus,
      redis: redisStatus,
      queue: queueStatus,
      providers
    });
    
    // Return health status
    return res.status(200).json({
      status: overallStatus,
      redis: redisStatus,
      queue: queueStatus,
      providers
    });
    
  } catch (error) {
    // Log error
    logger.errorWithStack('Health check failed', error);
    
    // Return 500 for health check errors
    return res.status(500).json({
      status: 'unhealthy',
      error: 'Health check failed'
    });
  }
});

// Existing routes
app.get('/api/hello', (req: Request, res: Response) => {
  res.json({ message: 'Hello from the server! 🚀' });
});

app.get('/api/status', (req: Request, res: Response) => {
  res.json({ 
    status: 'Server is running',
    timestamp: new Date().toISOString()
  });
});

// Error handling middleware
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  logger.errorWithStack('Unhandled error', err);
  
  res.status(500).json({ error: 'Something went wrong!' });
});

// Start server
httpServer.listen(PORT, async () => {
  logger.info('Server started', {
    port: PORT,
    websocketPort: WEBSOCKET_PORT,
    environment: process.env.NODE_ENV || 'development'
  });

  // Ensure queue is active (may be paused from a previous graceful shutdown)
  try {
    await queueManager.resume();
    logger.info('Queue resumed on startup');
  } catch (error) {
    logger.errorWithStack('Failed to resume queue on startup', error);
  }

  // Recover running tasks on startup
  // Requirement 5.4, 5.5: Query Redis for running tasks and re-queue them
  try {
    const recoveredCount = await queueManager.recoverRunningTasks();
    logger.info('Task recovery completed', {
      recoveredTasks: recoveredCount
    });
  } catch (error) {
    logger.errorWithStack('Task recovery failed', error);
  }
});

// Initialize and register graceful shutdown handler
// Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7
const gracefulShutdown = new GracefulShutdown(
  queueManager,
  webSocketServer,
  browserManager,
  stateManager
);
gracefulShutdown.registerSignalHandlers();
