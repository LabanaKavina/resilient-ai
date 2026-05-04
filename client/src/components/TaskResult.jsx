/**
 * TaskResult component
 * Displays the final task result prominently.
 *
 * Requirements: 9.7
 *
 * @param {Object} props
 * @param {{ status: string, result?: { finalUrl?: string, pageTitle?: string } } | null} props.result
 */
const TaskResult = ({ result }) => {
  if (!result) return null;

  const isSuccess = result.status === 'completed';

  return (
    <div className={`task-result ${isSuccess ? 'result-success' : 'result-failure'}`} role="status">
      <h3>{isSuccess ? '✅ Task Completed' : '❌ Task Failed'}</h3>

      {result.result && (
        <div className="result-details">
          {result.result.error && (
            <p><strong>Error:</strong> {result.result.error}</p>
          )}
          {result.result.pageTitle && (
            <p><strong>Page Title:</strong> {result.result.pageTitle}</p>
          )}
          {result.result.finalUrl && (
            <p>
              <strong>Final URL:</strong>{' '}
              <a href={result.result.finalUrl} target="_blank" rel="noopener noreferrer">
                {result.result.finalUrl}
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default TaskResult;
