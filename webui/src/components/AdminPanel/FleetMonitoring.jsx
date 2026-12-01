import { useState } from 'react';
import { useSession } from '../../context/SessionContext.jsx';
import LlmCommentaryPanel from './LlmCommentaryPanel.jsx';
import OverseerControlPanel from './OverseerControlPanel.jsx';
import ReplaySnapshotHealth from './ReplaySnapshotHealth.jsx';
import AdminIpLogPanel from './AdminIpLogPanel.jsx';

export default function FleetMonitoring({ roster }) {
  const { session, llmControl, overseerControl, adminLogs, llmCommentaryState, overseerControlState } = useSession();
  const [clearingLlmHistory, setClearingLlmHistory] = useState(false);
  const [clearingOverseerHistory, setClearingOverseerHistory] = useState(false);
  const health = session?.health || null;

  const handleClearLlmHistory = async () => {
    const ok = window.confirm(
      'Clear LLM commentary history now? This resets chat context, bot memory, and rover activity metrics for narration.',
    );
    if (!ok) return;
    setClearingLlmHistory(true);
    try {
      await llmControl('clearHistory');
    } catch (err) {
      alert(err.message);
    } finally {
      setClearingLlmHistory(false);
    }
  };

  const handleClearOverseerHistory = async () => {
    const ok = window.confirm('Clear Overseer Control history now?');
    if (!ok) return;
    setClearingOverseerHistory(true);
    try {
      await overseerControl('clearHistory');
    } catch (err) {
      alert(err.message);
    } finally {
      setClearingOverseerHistory(false);
    }
  };

  return (
    <>
      <div className="grid min-w-0 items-start gap-0.5 @2xl:grid-cols-2">
        <ReplaySnapshotHealth health={health} roster={roster} />
        <AdminIpLogPanel entries={adminLogs} />
      </div>
      <div className="grid min-w-0 items-start gap-0.5 @2xl:grid-cols-2">
        <LlmCommentaryPanel state={llmCommentaryState} onClearHistory={handleClearLlmHistory} clearingHistory={clearingLlmHistory} />
        <OverseerControlPanel state={overseerControlState} onClearHistory={handleClearOverseerHistory} clearingHistory={clearingOverseerHistory} />
      </div>
    </>
  );
}
