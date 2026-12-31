// Row holding the server log.
import LogPanel from '../LogPanel.jsx';

export default function LogsRow({ className = '' }) {
  return (
    <div className={`panel ${className}`}>
      <LogPanel />
    </div>
  );
}
