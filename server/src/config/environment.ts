/**
 * Environment Configuration Loader
 * Reads and validates environment variables for the application.
 *
 * Requirements: 10.1, 10.2, 10.3, 10.4, 10.5
 */

/**
 * Application configuration loaded from environment variables.
 */
export interface AppConfig {
  /** OpenAI API key (Requirement 10.1) */
  openaiApiKey: string;
  /** Anthropic API key (Requirement 10.2) */
  anthropicApiKey: string;
  /** Redis connection URL (Requirement 10.3) */
  redisUrl: string;
  /** WebSocket server port (Requirement 10.4, default 3001) */
  websocketPort: number;
  /** HTTP server port (Requirement 10.5, default 3000) */
  port: number;
  /** Node environment (optional) */
  nodeEnv: string;
  /** Log level (optional, default 'info') */
  logLevel: string;
  /** Max concurrent jobs (optional, default 5) */
  maxConcurrency: number;
  /** Run browser in headless mode (optional, default true) */
  browserHeadless: boolean;
}

/**
 * Check whether an API key string is a real configured value
 * (not empty and not a placeholder).
 */
export function isValidApiKey(key: string): boolean {
  if (!key) return false;
  const placeholders = [
    'your_openai_api_key_here',
    'your_anthropic_api_key_here',
    'your_api_key_here',
  ];
  return !placeholders.includes(key.trim().toLowerCase());
}

/**
 * Load configuration from environment variables.
 * Does NOT validate required keys — call `validateConfig` separately for that.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  return {
    openaiApiKey: env.OPENAI_API_KEY ?? '',
    anthropicApiKey: env.ANTHROPIC_API_KEY ?? '',
    redisUrl: env.REDIS_URL ?? 'redis://localhost:6379',
    websocketPort: parseIntWithDefault(env.WEBSOCKET_PORT, 3001),
    port: parseIntWithDefault(env.PORT, 3000),
    nodeEnv: env.NODE_ENV ?? 'development',
    logLevel: env.LOG_LEVEL ?? 'info',
    maxConcurrency: parseIntWithDefault(env.MAX_CONCURRENCY, 5),
    browserHeadless: parseBoolWithDefault(env.BROWSER_HEADLESS, true),
  };
}

/**
 * Validation errors returned by `validateConfig`.
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validate that the loaded configuration meets startup requirements.
 *
 * Requirement 10.6: Fail to start if required env vars missing.
 * Requirement 10.7: At least one LLM provider API key must be configured.
 */
export function validateConfig(config: AppConfig): ValidationResult {
  const errors: string[] = [];

  // Requirement 10.7: At least one LLM provider API key must be present
  const hasOpenai = isValidApiKey(config.openaiApiKey);
  const hasAnthropic = isValidApiKey(config.anthropicApiKey);

  if (!hasOpenai && !hasAnthropic) {
    errors.push(
      'At least one LLM provider API key must be configured (OPENAI_API_KEY or ANTHROPIC_API_KEY)'
    );
  }

  // Requirement 10.3: Redis URL is required
  if (!config.redisUrl) {
    errors.push('REDIS_URL environment variable is required');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Return the list of configured LLM provider names.
 */
export function getConfiguredProviders(config: AppConfig): string[] {
  const providers: string[] = [];
  if (isValidApiKey(config.openaiApiKey)) providers.push('openai');
  if (isValidApiKey(config.anthropicApiKey)) providers.push('claude');
  return providers;
}

// ── helpers ──────────────────────────────────────────────────────────────────

function parseIntWithDefault(value: string | undefined, defaultValue: number): number {
  if (!value) return defaultValue;
  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? defaultValue : parsed;
}

function parseBoolWithDefault(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value === '') return defaultValue;
  const lower = value.toLowerCase();
  if (lower === 'true' || lower === '1' || lower === 'yes') return true;
  if (lower === 'false' || lower === '0' || lower === 'no') return false;
  return defaultValue;
}
