import { useState } from 'react';
import { useSession } from '../../../core/session/SessionContext.jsx';
import { useConfirm } from '../../../ui/Popup/useConfirm.js';
import OverseerControlPanel from './OverseerControlPanel.jsx';
import ReplaySnapshotHealth from './ReplaySnapshotHealth.jsx';
import AdminIpLogPanel from './AdminIpLogPanel.jsx';

export default function FleetMonitoring({ roster }) {
  const confirm = useConfirm();
  const { session, overseerControl, adminLogs, overseerControlState } = useSession();
  const [clearingOverseerHistory, setClearingOverseerHistory] = useState(false);
  const health = session?.health || null;

  const handleClearOverseerHistory = async () => {
    const ok = await confirm('Clear Overseer Control history now?', 'Clear');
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
      <OverseerControlPanel state={overseerControlState} onClearHistory={handleClearOverseerHistory} clearingHistory={clearingOverseerHistory} />
    </>
  );
}
