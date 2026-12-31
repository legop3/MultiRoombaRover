import { useMemo, useState } from 'react';
import { useSession } from '../../../core/session/SessionContext.jsx';
import { useSocket } from '../../../core/socket/SocketContext.jsx';
import { useManagementRecords } from '../../../pages/admin/components/RoverConfigurationEditor.jsx';
import SessionControls from './SessionControls.jsx';
import FleetRoverList from './FleetRoverList.jsx';
import FleetRoverConfiguration from './FleetRoverConfiguration.jsx';
import SourceMixer from './SourceMixer.jsx';
import FleetMonitoring from './FleetMonitoring.jsx';
import RewardOverlayPanel from './RewardOverlayPanel.jsx';

export default function AdminPanelContent() {
  const socket = useSocket();
  const { session, setSpeakerSourceGains } = useSession();
  const roster = useMemo(() => session?.roster ?? [], [session?.roster]);
  const [selectedId, setSelectedId] = useState('');
  const isAdmin =
    session?.role === 'admin' ||
    session?.role === 'lockdown';
  const isLockdownAdmin = session?.role === 'lockdown';

  const { records, error: managementError } = useManagementRecords(isAdmin ? socket : null);
  // A rover can have a management connection before it joins the driving roster.
  const fleet = new Map(roster.map(entry => [String(entry.id), entry]));
  for (const id of Object.keys(records)) {
    if (!fleet.has(id)) fleet.set(id, null);
  }

  if (!isAdmin) return null;

  return (
    <div className="@container min-w-0 space-y-0.5">
      <SessionControls />
      <div className="grid min-w-0 items-start gap-0.5 @2xl:grid-cols-2">
        <FleetRoverList roster={roster} fleet={fleet} records={records} managementError={managementError}
          isLockdownAdmin={isLockdownAdmin} selectedId={selectedId} onSelect={setSelectedId} />
        <SourceMixer channels={session?.speakerSourceChannels || []} saveGains={setSpeakerSourceGains} />
      </div>
      <FleetRoverConfiguration fleet={fleet} selectedId={selectedId} records={records}
        socket={socket} onClose={() => setSelectedId('')} />
      <FleetMonitoring roster={roster} />
      <RewardOverlayPanel />
    </div>
  );
}
