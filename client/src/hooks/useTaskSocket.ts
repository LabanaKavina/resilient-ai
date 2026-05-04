import { useEffect, useRef, useCallback, useState } from 'react';
import { io, Socket } from 'socket.io-client';

export interface LogEntry {
  type: string;
  timestamp: string;
  message: string;
}

export interface TaskCompletedData {
  threadId: string;
  timestamp: string;
  status: 'completed' | 'failed';
  result?: {
    finalUrl?: string;
    pageTitle?: string;
    data?: unknown;
    screenshotPath?: string | null;
  };
}

interface EventData {
  threadId?: string;
  timestamp?: string;
  provider?: string;
  stepIndex?: number;
  stepDescription?: string;
  tool?: string;
  success?: boolean;
  error?: string;
  recoverable?: boolean;
  status?: string;
  reason?: string;
  message?: string;
  result?: unknown;
}

function buildMessage(event: string, data: EventData): string {
  switch (event) {
    case 'task_started':
      return `Task started (provider: ${data.provider})`;
    case 'step_executing':
      return `Step ${data.stepIndex}: ${data.stepDescription} [${data.tool}]`;
    case 'step_completed':
      return `Step ${data.stepIndex} ${data.success ? 'completed' : 'failed'}`;
    case 'error_occurred':
      return `Error at step ${data.stepIndex}: ${data.error}${data.recoverable ? ' (recoverable)' : ''}`;
    case 'task_completed':
      return `Task ${data.status}`;
    case 'provider_selected':
      return `Provider selected: ${data.provider} — ${data.reason}`;
    case 'server_shutting_down':
      return data.message || 'Server shutting down';
    default:
      return JSON.stringify(data);
  }
}

const SOCKET_EVENTS = [
  'task_started',
  'step_executing',
  'step_completed',
  'error_occurred',
  'task_completed',
  'provider_selected',
  'server_shutting_down',
] as const;

/**
 * Custom hook that manages a Socket.IO connection for a given threadId.
 *
 * Requirements: 8.2, 9.6
 */
export function useTaskSocket() {
  const socketRef = useRef<Socket | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [result, setResult] = useState<TaskCompletedData | null>(null);

  const appendLog = useCallback((type: string, data: EventData) => {
    setLogs((prev) => [
      ...prev,
      {
        type,
        timestamp: data.timestamp || new Date().toISOString(),
        message: buildMessage(type, data),
      },
    ]);
  }, []);

  const connect = useCallback(
    (threadId: string) => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }

      setLogs([]);
      setResult(null);

      const socket = io({
        path: '/socket.io',
        transports: ['websocket', 'polling'],
      });

      socketRef.current = socket;

      socket.on('connect', () => {
        socket.emit('subscribe', { threadId });
      });

      SOCKET_EVENTS.forEach((event) => {
        socket.on(event, (data: EventData) => {
          appendLog(event, data);

          if (event === 'task_completed') {
            setResult(data as TaskCompletedData);
          }
        });
      });
    },
    [appendLog],
  );

  const disconnect = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      socketRef.current?.disconnect();
    };
  }, []);

  return { logs, result, connect, disconnect };
}
