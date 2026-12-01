// Admin Panel Content
// Purpose: Defines the Admin Panel Content module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../../context/SessionContext.jsx';
import { useSocket } from '../../context/SocketContext.jsx';
import RoverConfigurationEditor, { useManagementRecords } from '../../admin/components/RoverConfigurationEditor.jsx';
import Tabs, { Tab, TabList } from '../Tabs/index.jsx';
import LlmCommentaryPanel from './LlmCommentaryPanel.jsx';
import OverseerControlPanel from './OverseerControlPanel.jsx';
import ReplaySnapshotHealth from './ReplaySnapshotHealth.jsx';
import AdminIpLogPanel from './AdminIpLogPanel.jsx';
import RoverLabel from '../RoverLabel/index.jsx';
import CardFrame from '../CardFrame/index.jsx';

const MODES = [
  { key: 'open', label: 'Open' },
  { key: 'turns', label: 'Turns' },
  { key: 'admin', label: 'Admin' },
  { key: 'lockdown', label: 'Lockdown' },
];

function SourceGainSlider({ channel, saveGains }) {
  const { id, label, gainDb, muted } = channel;
  const [draft, setDraft] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const uncommitted = useRef(null);
  const value = draft ?? gainDb;

  function commit() {
    const next = uncommitted.current;
    if (next === null) return;
    // Consume the edit before awaiting so release and blur cannot both save it.
    uncommitted.current = null;
    if (next === gainDb) {
      setDraft(null);
      return;
    }

    void save({ gainDb: next });
  }

  async function save(patch) {
    setPending(true);
    setError('');
    try {
      await saveGains({ [id]: patch });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setDraft(null);
      setPending(false);
    }
  }

  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-0.5 py-0.5">
      <label className="grid gap-0.5 text-xs text-slate-200">
        <span className="flex justify-between">
          <span>{label}</span>
          <span>{`${value > 0 ? '+' : ''}${value.toFixed(1)} dB`}</span>
        </span>
        <input type="range" min="-12" max="12" step="0.1" value={value} disabled={pending}
          className="w-full"
          onChange={event => {
            const next = Number(event.target.value);
            uncommitted.current = next;
            setDraft(next);
            setError('');
          }}
          onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </label>
      <label className="inline-flex items-center gap-0.5 text-xs">
        <input type="checkbox" checked={muted} disabled={pending}
          aria-label={`Mute ${label}`}
          onChange={event => void save({ muted: event.target.checked })} />
        Mute
      </label>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

function SourceMixer({ channels, saveGains }) {
  return (
    <CardFrame title="Global source mixer" bodyClassName="px-0.5">
      {channels.map(channel => (
        <SourceGainSlider key={channel.id} channel={channel} saveGains={saveGains} />
      ))}
    </CardFrame>
  );
}

function SpeakerControls({ rover, setSpeaker }) {
  const { volume, sync1, sync2 } = rover.speaker;
  const [draft, setDraft] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function apply(settings) {
    setPending(true);
    setError('');
    try {
      await setSpeaker(rover.id, settings);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setDraft(null);
      setPending(false);
    }
  }

  function commit() {
    if (draft !== null && !pending) {
      if (draft === volume) setDraft(null);
      else void apply({ volume: draft });
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-0.5 gap-y-0.5 text-xs text-slate-300">
      <label className="grid gap-0.5">
        <span>Speaker volume · {draft ?? volume}%</span>
        <input type="range" min="0" max="100" value={draft ?? volume} disabled={pending}
          aria-label={`${rover.name || rover.id} speaker volume`} className="w-full"
          onChange={event => setDraft(Number(event.target.value))}
          onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </label>
      <div className="flex gap-0.5">
        <label className="inline-flex items-center gap-0.5"><input type="checkbox" checked={sync1} disabled={pending}
          onChange={event => void apply({ sync1: event.target.checked })} /> Sync 1</label>
        <label className="inline-flex items-center gap-0.5"><input type="checkbox" checked={sync2} disabled={pending}
          onChange={event => void apply({ sync2: event.target.checked })} /> Sync 2</label>
      </div>
      {error && <p role="alert" className="text-red-400">{error}</p>}
    </div>
  );
}

function buildPrivateSafetyDraft(rover) {
  const safety = rover?.private?.safety || {};
  return {
    speedLimitEnabled: Boolean(safety.speedLimitEnabled),
    speedLimitMaxWheelSpeed: Number.isFinite(safety.speedLimitMaxWheelSpeed)
      ? safety.speedLimitMaxWheelSpeed
      : 250,
    hardOvercurrentEnabled: Boolean(safety.hardOvercurrentEnabled),
    overcurrentStopMs: Number.isFinite(safety.overcurrentStopMs)
      ? safety.overcurrentStopMs
      : 300,
    hardBumpEnabled: Boolean(safety.hardBumpEnabled),
    bumpBackoffSpeed: Number.isFinite(safety.bumpBackoffSpeed)
      ? safety.bumpBackoffSpeed
      : 250,
    bumpBackoffMs: Number.isFinite(safety.bumpBackoffMs)
      ? safety.bumpBackoffMs
      : 350,
    cliffEnabled: Boolean(safety.cliffEnabled),
    cliffBackoffSpeed: Number.isFinite(safety.cliffBackoffSpeed)
      ? safety.cliffBackoffSpeed
      : 250,
    cliffBackoffMs: Number.isFinite(safety.cliffBackoffMs)
      ? safety.cliffBackoffMs
      : 500,
    // Virtual wall is default-on for private rovers. Older rover hellos will
    // not include this field, so the admin form mirrors the server default
    // instead of rendering an unchecked box that would accidentally disable it.
    virtualWallEnabled: safety.virtualWallEnabled == null ? true : Boolean(safety.virtualWallEnabled),
    virtualWallBackoffSpeed: Number.isFinite(safety.virtualWallBackoffSpeed)
      ? safety.virtualWallBackoffSpeed
      : 250,
    virtualWallBackoffMs: Number.isFinite(safety.virtualWallBackoffMs)
      ? safety.virtualWallBackoffMs
      : 500,
    triggerCooldownMs: Number.isFinite(safety.triggerCooldownMs)
      ? safety.triggerCooldownMs
      : 800,
  };
}

export default function AdminPanelContent() {
  const socket = useSocket();
  const {
    session,
    lockRover,
    setMode,
    requestControl,
    setGlobalObjective,
    setAdminReason,
    rebootRover,
    updateRover,
    updateAllRovers,
    setSpeaker,
    setSpeakerSourceGains,
    setPrivateSafety,
    llmControl,
    overseerControl,
    adminLogs,
    llmCommentaryState,
    overseerControlState,
  } = useSession();
  const roster = useMemo(() => session?.roster ?? [], [session?.roster]);
  const [view, setView] = useState('Rovers');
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
  const [lockStates, setLockStates] = useState({});
  const [rebootStates, setRebootStates] = useState({});
  const [updateStates, setUpdateStates] = useState({});
  const [clearingLlmHistory, setClearingLlmHistory] = useState(false);
  const [clearingOverseerHistory, setClearingOverseerHistory] = useState(false);
  const health = session?.health || null;
  const currentGoal = session?.globalObjective?.text || '';
  const goalUpdatedAt = session?.globalObjective?.updatedAt || null;
  const [goalDraft, setGoalDraft] = useState(currentGoal);
  const currentReason = session?.adminReason?.text || '';
  const reasonUpdatedAt = session?.adminReason?.updatedAt || null;
  const [reasonDraft, setReasonDraft] = useState(currentReason);
  const [privateSafetyDrafts, setPrivateSafetyDrafts] = useState({});
  const [privateSafetyDirty, setPrivateSafetyDirty] = useState({});

  const currentMode = session?.mode ?? 'open';

  const handleLockToggle = async (roverId, locked) => {
    try {
      await lockRover(roverId, locked);
      setLockStates((prev) => ({ ...prev, [roverId]: locked }));
    } catch (err) {
      alert(err.message);
    }
  };

  const handleModeChange = async (event) => {
    const mode = event.target.value;
    try {
      await setMode(mode);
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

  const handleGoalSave = async () => {
    try {
      await setGlobalObjective(goalDraft);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleGoalClear = async () => {
    try {
      await setGlobalObjective(null);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleReasonSave = async () => {
    try {
      await setAdminReason(reasonDraft);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleReasonClear = async () => {
    try {
      await setAdminReason(null);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleTestRewardOverlay = async () => {
    window.dispatchEvent(
      new CustomEvent('buttonBox:rewardRunLocalTest', {
        detail: {
          rewardName: 'Admin Mode',
          count: 1000,
          goal: 1000,
        },
      }),
    );
  };

  useEffect(() => {
    setGoalDraft(currentGoal);
  }, [currentGoal]);

  useEffect(() => {
    setReasonDraft(currentReason);
  }, [currentReason]);

  useEffect(() => {
    setPrivateSafetyDrafts((currentDrafts) => {
      const next = {};
      (roster || []).forEach((rover) => {
        if (!rover?.private?.enabled) return;
        // Session syncs can arrive while an admin is focused in one of these
        // inputs. Preserve that rover's local draft once touched; otherwise the
        // server roster remains the source of truth for newly connected rovers
        // and for rovers whose form is not being edited.
        next[rover.id] = privateSafetyDirty?.[rover.id]
          ? currentDrafts?.[rover.id] || buildPrivateSafetyDraft(rover)
          : buildPrivateSafetyDraft(rover);
      });
      return next;
    });
  }, [privateSafetyDirty, roster]);

  const lockMap = useMemo(() => {
    const map = {};
    roster.forEach((rover) => {
      map[rover.id] = lockStates[rover.id] ?? rover.locked;
    });
    return map;
  }, [roster, lockStates]);

  const updatePrivateSafetyDraft = (roverId, patch = {}) => {
    setPrivateSafetyDrafts((current) => ({
      ...(current || {}),
      [roverId]: { ...(current?.[roverId] || {}), ...(patch || {}) },
    }));
    // Mark the whole rover draft dirty rather than individual fields. The form
    // is saved as one object, so protecting it as one unit avoids partial
    // server refreshes that mix old roster values with the user's unsaved edit.
    setPrivateSafetyDirty((current) => ({ ...(current || {}), [roverId]: true }));
  };

  const handlePrivateSafetySave = async (roverId) => {
    try {
      const draft = privateSafetyDrafts?.[roverId];
      if (!draft) return;
      const resp = await setPrivateSafety(roverId, draft);
      if (resp?.safety) {
        setPrivateSafetyDrafts((current) => ({ ...(current || {}), [roverId]: resp.safety }));
      }
      setPrivateSafetyDirty((current) => {
        const next = { ...(current || {}) };
        delete next[roverId];
        return next;
      });
    } catch (err) {
      alert(err.message);
    }
  };

  if (!isAdmin) return null;

  const body = 'grid gap-0.5 p-0.5 text-sm';
  const columns = 'grid items-start gap-0.5 grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))]';

  return (
    <div className="min-w-0 space-y-0.5">
      <div className="flex flex-wrap items-center gap-0.5">
        <Tabs currentTab={view} onTabChange={setView}>
          <TabList>
            {['Rovers', 'Session', 'Monitoring'].map(name => <Tab key={name} id={name}>{name}</Tab>)}
          </TabList>
        </Tabs>
      </div>

      {/* Keep configuration drafts and management feedback while switching views. */}
      <div hidden={view !== 'Rovers'}>
        {managementError && <p role="alert">{managementError}</p>}
        {fleet.has(selectedId) ? <CardFrame title={`Configure ${fleet.get(selectedId)?.name || selectedId}`} color={fleet.get(selectedId)?.color}
          actions={<button className="button-dark" onClick={() => setSelectedId('')}>Back to rovers</button>}
          bodyClassName="grid gap-0.5 p-0.5 text-sm">
          {fleet.get(selectedId)?.private?.enabled && privateSafetyDrafts[selectedId] &&
            <PrivateSafetySettings safety={privateSafetyDrafts[selectedId]} editable={isLockdownAdmin}
              dirty={privateSafetyDirty[selectedId]} update={patch => updatePrivateSafetyDraft(selectedId, patch)}
              save={() => handlePrivateSafetySave(selectedId)} />}
          <RoverConfigurationEditor socket={socket} record={records[selectedId]} />
        </CardFrame> : <CardFrame title="Rovers" meta={fleet.size}
          actions={<button className="button-danger text-xs" disabled={!roster.length} onClick={handleUpdateAll}>Update all rovers</button>}
          bodyClassName="@container p-0.5 text-xs">
          {!fleet.size && <p>No rovers connected.</p>}
          <ul className="grid gap-0.5">
            {Array.from(fleet, ([id, rover]) => (
              <li key={id} className="surface grid items-start gap-0.5 @sm:grid-cols-2 @3xl:grid-cols-[minmax(9rem,1.3fr)_1fr_1.5fr_1fr]">
                <div className="grid justify-items-start gap-0.5">
                  <RoverLabel as="button" type="button" rover={rover} fallback={id} aria-label={`Configure ${rover?.name || id}`}
                    onClick={() => setSelectedId(id)} />
                  {rover ? <>
                    <code className="break-all">{rover.ipAddress || 'IP unavailable'}</code>
                    <span>Battery {rover.batteryState?.percentDisplay == null ? 'unavailable' : `${rover.batteryState.percentDisplay}%`}</span>
                  </> : <span>{records[id].online ? 'Management only' : 'Offline'}</span>}
                </div>
                {rover && <>
                  <fieldset className="min-w-0">
                    <legend className="font-semibold">Driver access</legend>
                    {lockMap[id] && rover.lockReason && <p>{rover.lockReason}</p>}
                    <div className="flex flex-wrap gap-0.5">
                      <button className="button-dark" onClick={() => handleLockToggle(rover.id, !lockMap[id])}>{lockMap[id] ? 'Unlock' : 'Lock'}</button>
                      <button className="button-dark" onClick={() => handleForceControl(rover.id)}>Force control</button>
                    </div>
                  </fieldset>
                  {rover.speaker && <SpeakerControls rover={rover} setSpeaker={setSpeaker} />}
                  <fieldset className="min-w-0 @3xl:col-start-4">
                    <legend className="font-semibold">Maintenance</legend>
                    <div className="flex flex-wrap gap-0.5">
                      <button className="button-dark" disabled={updateStates[id]} onClick={() => handleUpdate(rover)}>{updateStates[id] ? 'Updating…' : 'Update'}</button>
                      <button className="button-danger" disabled={rebootStates[id]} onClick={() => handleReboot(rover)}>{rebootStates[id] ? 'Rebooting…' : 'Reboot'}</button>
                    </div>
                  </fieldset>
                </>}
              </li>
            ))}
          </ul>
        </CardFrame>}
      </div>

      {view === 'Session' && <div className={columns}>
        <CardFrame title="Session controls" bodyClassName={body}>
          <label className="grid gap-0.5">Operating mode
            <select value={currentMode} onChange={handleModeChange} className="field-input">
              {MODES.map(mode => <option key={mode.key} value={mode.key}>{mode.label}</option>)}
            </select>
          </label>
          <SessionField label="Global objective" value={goalDraft} updated={goalUpdatedAt} change={setGoalDraft} save={handleGoalSave} clear={handleGoalClear} />
          <SessionField multiline label="Admin mode reason" value={reasonDraft} updated={reasonUpdatedAt} change={setReasonDraft} save={handleReasonSave} clear={handleReasonClear} />
        </CardFrame>
        {!!session?.speakerSourceChannels?.length && <SourceMixer channels={session.speakerSourceChannels} saveGains={setSpeakerSourceGains} />}
        <CardFrame title="Reward overlay" bodyClassName={body}>
          <button className="button-dark justify-self-start" onClick={handleTestRewardOverlay}>Test reward popup</button>
        </CardFrame>
      </div>}

      {view === 'Monitoring' && <div className={columns}>
        <ReplaySnapshotHealth health={health} roster={roster} />
        <AdminIpLogPanel entries={adminLogs} />
        <LlmCommentaryPanel state={llmCommentaryState} onClearHistory={handleClearLlmHistory} clearingHistory={clearingLlmHistory} />
        <OverseerControlPanel state={overseerControlState} onClearHistory={handleClearOverseerHistory} clearingHistory={clearingOverseerHistory} />
      </div>}
    </div>
  );
}

function SessionField({ label, multiline, value, updated, change, save, clear }) {
  const Input = multiline ? 'textarea' : 'input';
  return <div className="grid gap-0.5 pt-0.5">
    <label className="grid gap-0.5">{label}
      <Input className="field-input w-full" value={value} onChange={event => change(event.target.value)} />
    </label>
    <div className="flex flex-wrap items-center gap-0.5">
      <button className="button-dark" onClick={save}>Save</button>
      <button className="button-danger" onClick={clear}>Clear</button>
      {updated && <small className="text-slate-400">Updated {new Date(updated).toLocaleString()}</small>}
    </div>
  </div>;
}

function PrivateSafetySettings({ safety, editable, dirty, update, save }) {
  return <CardFrame title="Private safety" meta={editable ? undefined : 'Read only'} bodyClassName="p-0.5 text-xs">
  <fieldset disabled={!editable} className="grid gap-0.5">
    {Object.entries({ speedLimitEnabled: 'Speed limit', hardOvercurrentEnabled: 'Hard overcurrent', hardBumpEnabled: 'Hard bump', cliffEnabled: 'Cliff safety', virtualWallEnabled: 'Virtual wall' }).map(([key, label]) => (
      <label key={key} className="flex items-center gap-0.5">
        <input type="checkbox" checked={safety[key]} onChange={event => update({ [key]: event.target.checked })} />{label}
      </label>
    ))}
    <label className="flex flex-wrap items-center gap-0.5">Maximum wheel speed
      <input type="number" min="1" max="500" className="field-input w-20" value={safety.speedLimitMaxWheelSpeed}
        onChange={event => update({ speedLimitMaxWheelSpeed: Number(event.target.value) || 250 })} />
    </label>
    <button className="button-dark justify-self-start" disabled={!dirty} onClick={save}>Apply safety settings</button>
  </fieldset>
  </CardFrame>;
}
