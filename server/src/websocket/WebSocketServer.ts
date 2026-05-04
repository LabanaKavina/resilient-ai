/**
 * WebSocket Server Module
 * Initializes Socket.IO server for real-time task updates
 * 
 * Requirements: 8.1, 8.2, 10.4
 */

import { Server as SocketIOServer } from 'socket.io';
import { Server as HTTPServer } from 'http';

/**
 * WebSocketServer class
 * Manages Socket.IO server instance and client connections
 */
export class WebSocketServer {
  private io: SocketIOServer | null = null;
  private port: number;

  /**
   * Constructor
   * @param port - WebSocket port (default: 3001)
   */
  constructor(port: number = 3001) {
    this.port = port;
  }

  /**
   * Initialize Socket.IO server
   * Requirement 8.1: Initialize WebSocket server on startup
   * Requirement 8.2: Handle client connections
   * Requirement 10.4: Configure WebSocket port from environment variable
   * 
   * @param httpServer - Express HTTP server instance
   * @returns Socket.IO server instance
   */
  initialize(httpServer: HTTPServer): SocketIOServer {
    // Create Socket.IO server attached to HTTP server
    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin: '*', // Allow all origins for development
        methods: ['GET', 'POST']
      },
      path: '/socket.io'
    });

    // Handle client connections
    this.io.on('connection', (socket) => {
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'WebSocket client connected',
        socketId: socket.id
      }));

      // Handle subscribe event
      // Requirement 8.2: Handle "subscribe" event from clients with threadId
      socket.on('subscribe', (data: { threadId: string }) => {
        const { threadId } = data;

        if (!threadId) {
          console.error(JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'error',
            message: 'Subscribe event received without threadId',
            socketId: socket.id
          }));
          return;
        }

        // Join client to room for specific threadId
        socket.join(threadId);

        console.log(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'info',
          message: 'Client subscribed to thread',
          socketId: socket.id,
          threadId
        }));
      });

      // Handle client disconnections
      socket.on('disconnect', (reason) => {
        console.log(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'info',
          message: 'WebSocket client disconnected',
          socketId: socket.id,
          reason
        }));
      });

      // Handle connection errors
      socket.on('error', (error) => {
        console.error(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          message: 'WebSocket connection error',
          socketId: socket.id,
          error: error.message
        }));
      });
    });

    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      message: 'WebSocket server initialized',
      port: this.port
    }));

    return this.io;
  }

  /**
   * Get Socket.IO server instance
   * @returns Socket.IO server instance or null if not initialized
   */
  getIO(): SocketIOServer | null {
    return this.io;
  }

  /**
   * Close all WebSocket connections
   * Requirement 15.4: Close WebSocket connections during graceful shutdown
   */
  async close(): Promise<void> {
    if (this.io) {
      // Emit shutdown notification to all connected clients
      this.io.emit('server_shutting_down', {
        message: 'Server is shutting down gracefully',
        timestamp: new Date().toISOString()
      });

      // Close all connections
      this.io.close();

      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'WebSocket server closed'
      }));

      this.io = null;
    }
  }

  /**
   * Check if WebSocket server is initialized
   * @returns true if initialized, false otherwise
   */
  isInitialized(): boolean {
    return this.io !== null;
  }

  /**
   * Emit event to specific thread room
   * Requirements: 8.3, 8.4, 8.5, 8.6, 8.7, 11.5
   * 
   * @param event - Event name
   * @param data - Event data (must include threadId)
   */
  emit(event: string, data: any): void {
    if (!this.io) {
      console.warn(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'warn',
        message: 'Cannot emit event: WebSocket server not initialized',
        event
      }));
      return;
    }

    // Extract threadId from data
    const { threadId } = data;

    if (!threadId) {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Cannot emit event: threadId missing from data',
        event,
        data
      }));
      return;
    }

    // Emit to specific thread room
    this.io.to(threadId).emit(event, data);

    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      message: 'WebSocket event emitted',
      event,
      threadId
    }));
  }
}
