import { useState } from 'react';
import { useSession } from '../../context/SessionContext.jsx';
import CardFrame from '../CardFrame/index.jsx';
import RoverLabel from '../RoverLabel/index.jsx';
import SpeakerControls from './SpeakerControls.jsx';
import VideoBitrateControls from './VideoBitrateControls.jsx';

import PrivateRoverSettings from './PrivateRoverSettings.jsx';

function rowBackground(rover) {
  if (rover?.locked) return 'bg-red-900/40';
  if (rover?.private?.enabled && rover.private.open) return 'bg-amber-700/35 border border-amber-200/30';
  return '';
}

export default function FleetRoverList({ roster, fleet, records, managementError, selectedId, onSelect, isLockdownAdmin }) {
  const { lockRover, requestControl, rebootRover, updateRover, updateAllRovers, setSpeaker, setVideoBitrate } = useSession();
  const [rebootStates, setRebootStates] = useState({});
  const [updateStates, setUpdateStates] = useState({});

  const handleLockToggle = async (roverId, locked) => {
    try {
      await lockRover(roverId, locked);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleForceControl = async (roverId) => {
    try {
      await requestControl(roverId, { force: true });
    } catch (err) {
      alert(err.message);
    }
  };

  const handleReboot = async (rover) => {
    if (!rover?.id) return;
    const ok = window.confirm(`Reboot rover "${rover.name || rover.id}" now?`);
    if (!ok) return;
    setRebootStates((prev) => ({ ...prev, [rover.id]: true }));
    try {
      await rebootRover(rover.id);
    } catch (err) {
      alert(err.message);
    } finally {
      setRebootStates((prev) => ({ ...prev, [rover.id]: false }));
    }
  };

  const handleUpdate = async (rover) => {
    if (!rover?.id) return;
    const ok = window.confirm(
      `Update rover "${rover.name || rover.id}" now? The rover will git pull the repo, run the roverd installer, and may disconnect while services restart.`,
    );
    if (!ok) return;
    setUpdateStates((prev) => ({ ...prev, [rover.id]: true }));
    try {
      // The rover acknowledges once the privileged self-update helper has been
      // launched, not when the full install finishes. That is deliberate: a
      // successful installer run restarts roverd, so waiting for completion over
      // the same websocket would make the button look failed even when the
      // update is doing exactly what it should.
      await updateRover(rover.id);
    } catch (err) {
      alert(err.message);
    } finally {
      setUpdateStates((prev) => ({ ...prev, [rover.id]: false }));
    }
  };

  const handleUpdateAll = async () => {
    const roverCount = roster.filter((rover) => rover?.id).length;
    if (roverCount === 0) return;

    const ok = window.confirm(
      `Update all ${roverCount} rover${roverCount === 1 ? '' : 's'} now? Each rover will run its self-update and reboot if the update starts successfully.`,
    );
    if (!ok) return;

    try {
      // The server owns the fan-out because it has the authoritative online
      // rover map and can enforce admin privileges once before issuing the
      // existing per-rover update command to every connected rover.
      const result = await updateAllRovers();
      if (result?.failed?.length) {
        alert(`Update requested for ${result.updated?.length || 0} rover(s). ${result.failed.length} rover(s) failed to queue.`);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <CardFrame title={`Rovers (${fleet.size})`} bodyClassName="space-y-0.5 p-0.5 text-xs"
      actions={<button className="button-danger text-xs" disabled={!roster.length} onClick={handleUpdateAll}>Update all rovers</button>}>
      {managementError && <p role="alert">{managementError}</p>}
      {!fleet.size && <p>No rovers connected.</p>}
      <ul className="space-y-0.5">
        {Array.from(fleet, ([id, rover]) => (
          <li key={id} className={`surface space-y-0.5 ${rowBackground(rover)}`}>
            <div className="flex flex-wrap items-center justify-between gap-0.5">
              <button type="button" className="flex min-w-0 flex-wrap items-center gap-0.5 text-left"
                aria-label={`Configure ${rover?.name || id}`} aria-expanded={id === selectedId}
                onClick={() => onSelect(id)}>
                <RoverLabel rover={rover} fallback={id} />
              </button>
              {rover && <div className="flex flex-wrap gap-0.5">
                {!rover.private?.enabled && <button className="button-dark" onClick={() => handleLockToggle(id, !rover.locked)}>{rover.locked ? 'Unlock' : 'Lock'}</button>}
                <button className="button-dark" onClick={() => handleForceControl(id)}>Force control</button>
                <button className="button-dark" disabled={updateStates[id]} onClick={() => handleUpdate(rover)}>{updateStates[id] ? 'Updating…' : 'Update'}</button>
                <button className="button-danger" disabled={rebootStates[id]} onClick={() => handleReboot(rover)}>{rebootStates[id] ? 'Rebooting…' : 'Reboot'}</button>
              </div>}
            </div>
            {rover ? <dl className="flex flex-wrap gap-x-2 gap-y-0.5">
              <div className="flex items-baseline gap-1"><dt className="text-slate-400">Battery:</dt><dd>{rover.batteryState?.percentDisplay == null ? 'Unavailable' : `${rover.batteryState.percentDisplay}%`}</dd></div>
              <div className="flex items-baseline gap-1"><dt className="text-slate-400">IP:</dt><dd className="font-mono select-all">{rover.ipAddress || 'Unavailable'}</dd></div>
              {rover.locked && rover.lockReason && rover.lockReason !== 'private' && <div className="flex gap-0.5"><dt>Lock reason</dt><dd>{rover.lockReason}</dd></div>}
            </dl> : <p>{records[id].online ? 'Management only' : 'Offline'}</p>}
            {rover?.private?.enabled && <PrivateRoverSettings rover={rover} editable={isLockdownAdmin} toggleAccess={handleLockToggle} />}
            {rover?.speaker && <SpeakerControls rover={rover} setSpeaker={setSpeaker} />}
            {rover?.video?.bitrate && <VideoBitrateControls rover={rover} setVideoBitrate={setVideoBitrate} />}
          </li>
        ))}
      </ul>
    </CardFrame>
  );
}
