import { useState } from 'react';

/**
 * TaskSubmissionForm component
 * Provides text input for task description, LLM provider dropdown, and submit button.
 * 
 * Requirements: 9.1, 9.2, 9.3, 9.4
 * 
 * @param {Object} props
 * @param {function} props.onSubmit - Callback with (taskDescription, provider)
 * @param {boolean} props.isExecuting - Whether a task is currently running
 */
const TaskSubmissionForm = ({ onSubmit, isExecuting }) => {
  const [taskDescription, setTaskDescription] = useState('');
  const [provider, setProvider] = useState('auto');

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = taskDescription.trim();
    if (!trimmed) return;
    onSubmit(trimmed, provider);
  };

  return (
    <form className="task-form" onSubmit={handleSubmit}>
      <div className="form-group">
        <label htmlFor="task-input">Task Description</label>
        <input
          id="task-input"
          type="text"
          placeholder="Describe the browser task to automate..."
          value={taskDescription}
          onChange={(e) => setTaskDescription(e.target.value)}
          disabled={isExecuting}
          aria-label="Task description"
        />
      </div>

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="provider-select">LLM Provider</label>
          <select
            id="provider-select"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            disabled={isExecuting}
            aria-label="LLM provider"
          >
            <option value="auto">Auto</option>
            <option value="openai">OpenAI</option>
            <option value="claude">Claude</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={isExecuting || !taskDescription.trim()}
          aria-label="Start task"
        >
          {isExecuting ? 'Running...' : 'Start'}
        </button>
      </div>
    </form>
  );
};

export default TaskSubmissionForm;
