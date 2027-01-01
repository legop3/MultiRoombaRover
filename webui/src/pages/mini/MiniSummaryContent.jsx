// Mini Summary Content
// Purpose: Room-display page that rotates through the rovers in use, or shows the whole fleet when none are.
import { useSettingsNamespace } from '../../core/settings/index.js';
import SpectatorSettings from '../../features/settings/SpectatorSettings/index.jsx';
import SpectatorReplayPopup from '../../features/settings/SpectatorSettings/ReplayPopup.jsx';
import { useMemo } from 'react';
import { useSession } from '../../core/session/SessionContext.jsx';
import { useVisualTelemetryFrames } from '../../core/telemetry/TelemetryContext.jsx';
import { useRoverSnapshots } from '../../features/video/useSnapshotFeeds.js';
import { useSpectatorMode } from '../../features/session/useSpectatorMode.js';
import useDefaultNickname from '../../features/session/useDefaultNickname.js';
import useUserIdentitySync from '../../features/session/useUserIdentitySync.js';
import PtzLiveVideo from '../../features/ptz/PtzLiveVideo.jsx';
import InfoColumn from './components/InfoColumn.jsx';
import PtzUserColumn from './components/PtzUserColumn.jsx';
import RoverPane from './components/RoverPane.jsx';
import useCameraRotation from './useCameraRotation.js';
import { formatDriverLabel } from './utils.js';

const VIEW_OPTIONS = [
  { key: 'rotateCameras', label: 'Rotate cameras' },
  { key: 'showReplayPopups', label: 'Replay popups' },
];

export default function MiniSummaryContent() {
  const { session } = useSession();
  const { value: viewPreferences, save: saveViewPreferences, status: settingsStatus } = useSettingsNamespace('miniPage');
  const updateViewPreference = (key, enabled) => saveViewPreferences({ [key]: enabled });
  const spectatorReady = useSpectatorMode();
  useDefaultNickname();
  // Mini renders outside App.jsx, so it must run the same persisted identity
  // heartbeat itself. This keeps cookie-backed identity and saved nickname
  // metadata current without changing the mini page's layout or controls.
  useUserIdentitySync();
  const inLockdown = session?.mode === 'lockdown';
  const canSpectateVideo = Boolean(session?.isLocalNetwork);
  const frames = useVisualTelemetryFrames();
  const roster = session?.roster ?? [];
  const ptz = session?.ptzCamera || null;
  const ptzOperatorLabel = String(ptz?.turn?.queue?.find((entry) => entry.socketId === ptz.turn.currentId)?.name || '').trim();
  const hasActivePtzOperator = Boolean(ptz?.enabled && ptzOperatorLabel);
  const mediaRovers = useMemo(
    () => roster.filter((rover) => rover?.id),
    [roster],
  );

  const isUndocked = (rover) => (frames[rover.id]?.roverState ?? rover.roverState)?.docked === false;
  const hasUndocked = mediaRovers.some(isUndocked);
  const eligible = mediaRovers.filter((rover) =>
    rover.needsHelp || (hasUndocked ? isUndocked(rover) : rover.turn?.currentId)
  );
  const rotateCameras = viewPreferences?.rotateCameras !== false;
  const keys = rotateCameras ? eligible.map((rover) => `rover:${rover.id}`) : [];
  if (rotateCameras && hasActivePtzOperator) keys.push('ptz');
  const showFleet = keys.length === 0;
  // Cap the fleet page so adding rovers never shrinks a preview below one sixth of the display.
  const pageSize = 6;
  if (showFleet) {
    for (let start = 0; start < mediaRovers.length; start += pageSize) keys.push(`page:${start / pageSize}`);
  }
  const { current, next, standbyRef, countdownRef } = useCameraRotation(keys, showFleet);
  const pageStart = showFleet ? Math.max(0, keys.indexOf(current)) * pageSize : 0;
  const pageCount = Math.min(pageSize, mediaRovers.length - pageStart);
  const activeRover = eligible.find((rover) => current === `rover:${rover.id}`);
  const activePtz = current === 'ptz';
  const mountedRovers = showFleet
    ? mediaRovers.slice(pageStart, pageStart + pageSize)
    : eligible.filter((rover) => rover === activeRover || next === `rover:${rover.id}`);
  // The Echo Show can display several JPEG previews without opening a video decoder per tile.
  const snapshotFeeds = useRoverSnapshots(
    showFleet ? mountedRovers.map((rover) => rover.id) : [],
    { enabled: showFleet && spectatorReady && !inLockdown, version: session?.mode },
  );
  const activeFrame = activeRover ? frames[activeRover.id] || null : null;
  const driverLabel = activeRover ? formatDriverLabel({ roverId: activeRover.id, session }) : null;
  if (inLockdown) {
    return (
      <div className="relative flex h-screen w-screen items-center justify-center bg-black text-slate-200">
        <div className="surface max-w-sm space-y-0.5 p-1 text-center text-sm">
          <p className="text-lg font-semibold text-white">Mini spectator is disabled in lockdown.</p>
          <p className="text-slate-300">It will automatically resume once lockdown ends.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-black portrait:flex-col text-slate-100">
      <section
        aria-label={showFleet ? 'Fleet overview' : 'Camera'}
        className="relative h-full shrink-0 overflow-hidden bg-black portrait:min-h-0 portrait:flex-1"
        style={{ width: showFleet ? '100%' : activePtz ? 'min(100vw, calc(100vh * 16 / 9))' : 'min(100vw, calc(100vh * 4 / 3))' }}
      >
        {!mediaRovers.length && showFleet ? (
          <div className="grid h-full place-items-center text-slate-400">No rovers available.</div>
        ) : !spectatorReady ? (
          <div className="grid h-full place-items-center text-slate-400">Switching to spectator…</div>
        ) : (
          <div className={showFleet ? 'grid h-full auto-rows-fr grid-cols-[repeat(var(--columns),minmax(0,1fr))] gap-0 bg-black portrait:grid-cols-[repeat(var(--portrait-columns),minmax(0,1fr))]' : 'relative h-full'}
            style={showFleet ? { '--columns': pageCount > 4 ? 3 : Math.min(2, pageCount), '--portrait-columns': pageCount > 2 ? 2 : 1 } : undefined}
          >
            {mountedRovers.map((rover) => {
              const standby = !showFleet && rover !== activeRover;
              return (
                <RoverPane
                  key={rover.id}
                  ref={standby ? standbyRef : null}
                  rover={rover}
                  frame={frames[rover.id]}
                  preview={snapshotFeeds[rover.id]}
                  tile={showFleet}
                  standby={standby}
                  liveVideo={canSpectateVideo}
                />
              );
            })}
            {activePtz || next === 'ptz' ? (
              <div ref={activePtz ? null : standbyRef} aria-hidden={!activePtz}
                className={activePtz ? 'absolute inset-0' : 'pointer-events-none absolute inset-0 opacity-0'}>
                <PtzLiveVideo
                  monitorViewing={activePtz}
                  enabled={!inLockdown}
                  startMuted
                  className="relative h-full w-full bg-black"
                  videoClassName="h-full w-full object-cover"
                />
              </div>
            ) : null}
          </div>
        )}
      </section>
      {!showFleet && (
      <aside
        className="flex h-full min-w-0 flex-1 flex-col border-l border-slate-800/60 bg-black portrait:h-[30%] portrait:flex-none"
      >
        {activePtz ? (
          <PtzUserColumn label={ptzOperatorLabel} />
        ) : activeRover ? (
          <InfoColumn
            rover={activeRover}
            frame={activeFrame}
            driverLabel={driverLabel}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-sm text-slate-500">
            No active rover.
          </div>
        )}
        {next !== current && (
          <div aria-hidden="true" className="h-2 w-full shrink-0 overflow-hidden bg-neutral-800">
            <div ref={countdownRef} className="h-full origin-left bg-white" />
          </div>
        )}
      </aside>
      )}
      <SpectatorSettings options={VIEW_OPTIONS} preferences={viewPreferences} onToggle={updateViewPreference} />
      <SpectatorReplayPopup enabled={viewPreferences?.showReplayPopups !== false} ready={settingsStatus !== 'loading'} />
    </div>
  );
}
