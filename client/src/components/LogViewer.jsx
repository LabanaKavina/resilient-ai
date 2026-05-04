import { useEffect, useRef } from 'react';

/**
 * Format an ISO8601 timestamp for display.
 * Returns HH:MM:SS.mmm format.
 */
function formatTimestamp(isoString) {
  try {
    const d = new Date(isoString);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const ms = String(d.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  } catch {
    return isoString;
  }
}

/**
 * Derive a CSS class suffix from the event type.
 */
function eventClass(type) {
  if (type === 'error_occurred') return 'error';
  if (type === 'task_completed') return 'completed';
  if (type === 'step_completed') return 'step-done';
  if (type === 'step_executing') return 'step-exec';
  if (type === 'provider_selected') return 'info';
  return 'default';
}

/**
 * LogViewer component
 * Displays a scrollable list of log entries with timestamps.
 * Auto-scrolls to the latest entry.
 *
 * Requirements: 9.5, 9.6, 9.8
 *
 * @param {Object} props
 * @param {{ type: string, timestamp: string, message: string }[]} props.logs
 */
const LogViewer = ({ logs }) => {
  const bottomRef = useRef(null);

  // Auto-scroll to latest entry when logs change
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  return (
    <div className="log-viewer" role="log" aria-live="polite" aria-label="Task execution log">
      {logs.length === 0 && (
        <p className="log-empty">No events yet. Submit a task to begin.</p>
      )}
      {logs.map((entry, idx) => (
        <div key={idx} className={`log-entry log-${eventClass(entry.type)}`}>
          <span className="log-time">{formatTimestamp(entry.timestamp)}</span>
          <span className="log-msg">{entry.message}</span>
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  );
};

export default LogViewer;
