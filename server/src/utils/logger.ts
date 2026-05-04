/**
 * Structured Logging Utility
 * Provides JSON-formatted logging with configurable log levels
 * 
 * Requirements: 13.6, 13.7
 */

/**
 * Log levels in order of severity
 */
export enum LogLevel {
  DEBUG = 'debug',
  INFO = 'info',
  WARN = 'warn',
  ERROR = 'error'
}

/**
 * Base log entry structure
 */
interface BaseLogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
}

/**
 * Extended log entry with optional fields
 */
interface LogEntry extends BaseLogEntry {
  [key: string]: any;
}

/**
 * Logger configuration
 */
interface LoggerConfig {
  level: LogLevel;
  output: (entry: LogEntry) => void;
}

/**
 * Logger class for structured JSON logging
 */
class Logger {
  private config: LoggerConfig;
  private levelPriority: Record<LogLevel, number> = {
    [LogLevel.DEBUG]: 0,
    [LogLevel.INFO]: 1,
    [LogLevel.WARN]: 2,
    [LogLevel.ERROR]: 3
  };

  constructor(config?: Partial<LoggerConfig>) {
    // Default configuration
    this.config = {
      level: this.parseLogLevel(process.env.LOG_LEVEL) || LogLevel.INFO,
      output: (entry: LogEntry) => {
        // Write to stdout as JSON
        console.log(JSON.stringify(entry));
      },
      ...config
    };
  }

  /**
   * Parse log level from string
   * @param level - Log level string
   * @returns LogLevel enum value or null
   */
  private parseLogLevel(level?: string): LogLevel | null {
    if (!level) return null;
    
    const normalized = level.toLowerCase();
    switch (normalized) {
      case 'debug':
        return LogLevel.DEBUG;
      case 'info':
        return LogLevel.INFO;
      case 'warn':
      case 'warning':
        return LogLevel.WARN;
      case 'error':
        return LogLevel.ERROR;
      default:
        return null;
    }
  }

  /**
   * Check if a log level should be logged based on configured level
   * @param level - Log level to check
   * @returns True if should log
   */
  private shouldLog(level: LogLevel): boolean {
    return this.levelPriority[level] >= this.levelPriority[this.config.level];
  }

  /**
   * Create a log entry with timestamp and level
   * @param level - Log level
   * @param message - Log message
   * @param metadata - Additional metadata
   * @returns Log entry object
   */
  private createLogEntry(
    level: LogLevel,
    message: string,
    metadata?: Record<string, any>
  ): LogEntry {
    return {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...metadata
    };
  }

  /**
   * Log a message at the specified level
   * @param level - Log level
   * @param message - Log message
   * @param metadata - Additional metadata
   */
  private log(level: LogLevel, message: string, metadata?: Record<string, any>): void {
    if (!this.shouldLog(level)) {
      return;
    }

    const entry = this.createLogEntry(level, message, metadata);
    this.config.output(entry);
  }

  /**
   * Log debug message
   * @param message - Log message
   * @param metadata - Additional metadata
   */
  debug(message: string, metadata?: Record<string, any>): void {
    this.log(LogLevel.DEBUG, message, metadata);
  }

  /**
   * Log info message
   * @param message - Log message
   * @param metadata - Additional metadata
   */
  info(message: string, metadata?: Record<string, any>): void {
    this.log(LogLevel.INFO, message, metadata);
  }

  /**
   * Log warning message
   * @param message - Log message
   * @param metadata - Additional metadata
   */
  warn(message: string, metadata?: Record<string, any>): void {
    this.log(LogLevel.WARN, message, metadata);
  }

  /**
   * Log error message
   * @param message - Log message
   * @param metadata - Additional metadata
   */
  error(message: string, metadata?: Record<string, any>): void {
    this.log(LogLevel.ERROR, message, metadata);
  }

  /**
   * Log HTTP request
   * Requirement 13.1: Log all incoming requests with timestamp, method, path
   * @param method - HTTP method
   * @param path - Request path
   * @param metadata - Additional metadata
   */
  httpRequest(method: string, path: string, metadata?: Record<string, any>): void {
    this.info('HTTP request received', {
      method,
      path,
      ...metadata
    });
  }

  /**
   * Log LLM call
   * Requirement 13.2: Log provider name, model, token count
   * @param provider - LLM provider name
   * @param model - Model name
   * @param tokenCount - Token count
   * @param metadata - Additional metadata
   */
  llmCall(
    provider: string,
    model: string,
    tokenCount?: number,
    metadata?: Record<string, any>
  ): void {
    this.info('LLM call executed', {
      provider,
      model,
      tokenCount,
      ...metadata
    });
  }

  /**
   * Log tool execution
   * Requirement 13.3: Log tool name, parameters, execution time
   * @param toolName - Tool name
   * @param params - Tool parameters
   * @param executionTimeMs - Execution time in milliseconds
   * @param metadata - Additional metadata
   */
  toolExecution(
    toolName: string,
    params: Record<string, any>,
    executionTimeMs: number,
    metadata?: Record<string, any>
  ): void {
    this.info('Tool executed', {
      toolName,
      params,
      executionTimeMs,
      ...metadata
    });
  }

  /**
   * Log error with stack trace
   * Requirement 13.4: Log error message, stack trace, Thread_ID
   * @param message - Error message
   * @param error - Error object
   * @param threadId - Thread ID (optional)
   * @param metadata - Additional metadata
   */
  errorWithStack(
    message: string,
    error: Error | unknown,
    threadId?: string,
    metadata?: Record<string, any>
  ): void {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;

    this.error(message, {
      error: errorMessage,
      stack,
      threadId,
      ...metadata
    });
  }

  /**
   * Log state change
   * Requirement 13.5: Log all state changes persisted to Redis
   * @param threadId - Thread ID
   * @param changeType - Type of state change
   * @param metadata - Additional metadata
   */
  stateChange(
    threadId: string,
    changeType: string,
    metadata?: Record<string, any>
  ): void {
    this.info('State change persisted', {
      threadId,
      changeType,
      ...metadata
    });
  }

  /**
   * Set log level dynamically
   * @param level - New log level
   */
  setLevel(level: LogLevel): void {
    this.config.level = level;
  }

  /**
   * Get current log level
   * @returns Current log level
   */
  getLevel(): LogLevel {
    return this.config.level;
  }
}

/**
 * Default logger instance
 */
export const logger = new Logger();

/**
 * Create a new logger instance with custom configuration
 * @param config - Logger configuration
 * @returns New logger instance
 */
export function createLogger(config?: Partial<LoggerConfig>): Logger {
  return new Logger(config);
}
