/**
 * Task State Types
 * Defines the data structures for task state management in Redis
 */

export type TaskStatus = 'queued' | 'running' | 'paused' | 'completed' | 'failed';
export type StepStatus = 'pending' | 'executing' | 'completed' | 'failed';

export interface StepState {
  index: number;
  description: string;
  tool: string;
  params: Record<string, any>;
  status: StepStatus;
  result?: any;
  error?: string | null;
  retryCount: number;
  executedAt?: string | null;
}

export interface BrowserState {
  url: string;
  cookies: any[];
  localStorage: string;
}

export interface TaskState {
  threadId: string;
  taskDescription: string;
  provider: 'openai' | 'claude';
  status: TaskStatus;
  steps: StepState[];
  currentStepIndex: number;
  lastSuccessfulStepIndex: number;
  browserState: BrowserState;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface TaskResult {
  threadId: string;
  status: 'completed' | 'failed';
  result: {
    finalUrl: string;
    pageTitle: string;
    data: any;
    screenshotPath?: string | null;
  };
  completedAt: string;
  executionTimeMs: number;
}
