import { useState, useCallback, useEffect } from 'react';
import TaskSubmissionForm from './components/TaskSubmissionForm';
import LogViewer from './components/LogViewer';
import TaskResult from './components/TaskResult';
import { useTaskSocket } from './hooks/useTaskSocket';
import './App.css';

/**
 * Main App component
 * Handles task submission flow: submit → get threadId → connect WebSocket → display logs
 * Handles task completion: display result, re-enable submit button
 *
 * Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8
 */
const App = () => {
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState(null);
  const { logs, result, connect, disconnect } = useTaskSocket();

  // Re-enable the form when the task completes
  useEffect(() => {
    if (result) {
      setIsExecuting(false);
    }
  }, [result]);

  const handleSubmit = useCallback(
    async (taskDescription, provider) => {
      setIsExecuting(true);
      setError(null);
      disconnect(); // clean up any previous connection

      try {
        // POST task to backend
        const res = await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ task: taskDescription, provider }),
        });

        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || 'Failed to submit task');
        }

        // Connect WebSocket and subscribe to thread updates
        connect(data.threadId);
      } catch (err) {
        const msg = err.message || 'Failed to submit task';
        setError(msg);
        setIsExecuting(false);
      }
    },
    [connect, disconnect],
  );

  return (
    <div className="app">
      <header className="app-header">
        <h1>Resilient Automation Agent</h1>
        <p className="subtitle">AI-powered browser task automation</p>
      </header>

      <main className="app-main">
        <TaskSubmissionForm onSubmit={handleSubmit} isExecuting={isExecuting} />

        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}

        <TaskResult result={result} />

        <LogViewer logs={logs} />
      </main>
    </div>
  );
};

export default App;
