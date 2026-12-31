// Mini Summary Content
// Purpose: Defines the Mini Summary Content module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useSettingsNamespace } from '../../core/settings/index.js';
import SpectatorSettings from '../../features/settings/SpectatorSettings/index.jsx';
import SpectatorReplayPopup from '../../features/settings/SpectatorSettings/ReplayPopup.jsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../../core/session/SessionContext.jsx';
import { useVisualTelemetryFrames } from '../../core/telemetry/TelemetryContext.jsx';
import { useRoverSnapshots } from '../../features/video/useSnapshotFeeds.js';
import { useSpectatorMode } from '../../features/session/useSpectatorMode.js';
import useDefaultNickname from '../../features/session/useDefaultNickname.js';
import useUserIdentitySync from '../../features/session/useUserIdentitySync.js';
import PtzLiveVideo from '../../features/ptz/PtzLiveVideo.jsx';
import RoverMediaPlayer from '../../features/video/RoverMediaPlayer/index.jsx';
import RoverHelpOverlay from '../../features/rovers/RoverHelpOverlay/index.jsx';
import BatteryBar from '../../ui/BatteryBar/index.jsx';
import { displayDriverNameStyle, normalizeRoverColor } from '../../features/rovers/roverColor.js';
import InfoColumn from './components/InfoColumn.jsx';
import { ROTATE_MS } from './constants.js';
import { formatDriverLabel, getBatteryVisual } from './utils.js';

function AutoFitBoxText({ children, className = '', maxSize = 1000, minSize = 14 }) {
  const containerRef = useRef(null);
  const textRef = useRef(null);
  const [fontSize, setFontSize] = useState(maxSize);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const textEl = textRef.current;
    if (!container || !textEl) return undefined;

    let raf = null;
    const fit = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height) {
        scheduleFit();
        return;
      }

      /*
        Unlike the shared AutoFitText helper, the PTZ operator label has a real
        second constraint: before rotation, text length must fit the screen
        height and text thickness must fit the blue column width. Binary search
        lets the name use as much of both dimensions as possible without
        clipping either after the 90-degree transform.
      */
      let low = minSize;
      let high = maxSize;
      let best = minSize;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        textEl.style.fontSize = `${mid}px`;
        const fits = textEl.scrollWidth <= width && textEl.scrollHeight <= height;
        if (fits) {
          best = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      setFontSize(best);
    };

    const scheduleFit = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(fit);
    };

    scheduleFit();
    const ro = new ResizeObserver(scheduleFit);
    ro.observe(container);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [children, maxSize, minSize]);

  return (
    <div ref={containerRef} className="flex h-full w-full min-w-0 items-center justify-center overflow-hidden">
      <div
        ref={textRef}
        className={`whitespace-nowrap ${className}`}
        style={{ fontSize: `${fontSize}px`, lineHeight: 1 }}
      >
        {children}
      </div>
    </div>
  );
}

function MiniPtzUserColumn({ label }) {
  const columnRef = useRef(null);
  const [columnSize, setColumnSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const column = columnRef.current;
    if (!column) return undefined;

    const updateSize = () => {
      /*
        The label box is measured before rotation, so the blue column's screen
        height becomes the label's unrotated width, and the blue column's screen
        width becomes the label's unrotated height. That swapped geometry is the
        key difference from normal horizontal auto-fit text.
      */
      setColumnSize({
        width: column.clientWidth,
        height: column.clientHeight,
      });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(column);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={columnRef} className="relative flex h-full w-full min-w-0 items-center justify-center overflow-hidden bg-sky-600 text-white">
      {/*
        The mini page is intended for glanceable room displays, so the PTZ user
        gets the same right-side identity treatment as rover metadata while
        letting the blue column absorb any extra horizontal room after the
        full-height PTZ video takes the camera-shaped part of the viewport.
      */}
      {columnSize.width > 16 && columnSize.height > 16 ? (
        <div
          className="absolute left-1/2 top-1/2 origin-center -translate-x-1/2 -translate-y-1/2 rotate-90 px-2 text-center leading-none"
          style={{
            width: `${columnSize.height - 16}px`,
            height: `${columnSize.width - 16}px`,
          }}
        >
          {/*
            This fitter checks both text width and text height before rotation.
            After rotation, that means the username fits both the vertical
            reading length and the visible thickness of the blue column.
          */}
          <AutoFitBoxText className="font-black leading-none text-white" maxSize={1000} minSize={16}>
            {label}
          </AutoFitBoxText>
        </div>
      ) : null}
    </div>
  );
}

const VIEW_OPTIONS = [
  { key: 'rotateCameras', label: 'Rotate cameras' },
  { key: 'showReplayPopups', label: 'Replay popups' },
];

export default function MiniSummaryContent() {
  const { session } = useSession();
  const { value: viewPreferences, save: saveViewPreferences, status: settingsStatus } = useSettingsNamespace(
    'miniPage',
    { rotateCameras: true, showReplayPopups: true },
  );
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
  const [selected, setSelected] = useState(null);
  const current = keys.includes(selected) ? selected : keys[0];
  const [alternate, setAlternate] = useState(null);
  const following = keys[(keys.indexOf(current) + 1) % keys.length];
  const next = alternate && alternate.after === current && keys.includes(alternate.key) ? alternate.key : following;
  const afterNext = keys[(keys.indexOf(next) + 1) % keys.length];
  const standbyRef = useRef(null);
  const countdownRef = useRef(null);
  useEffect(() => {
    if (current !== selected) setSelected(current);
    if (next === current) return undefined;
    let timer;
    const switchWhenReady = () => {
      const pane = standbyRef.current;
      const video = pane?.querySelector('video');
      const image = pane?.querySelector('img');
      if (showFleet || video?.readyState >= 2 || (image?.complete && image.naturalWidth > 0)) {
        setAlternate(null);
        setSelected(next);
      } else if (afterNext !== current || following !== next) {
        // Give another camera a turn if this one failed to produce a frame.
        setAlternate({ after: current, key: afterNext === current ? following : afterNext });
      } else {
        timer = setTimeout(switchWhenReady, 500);
      }
    };
    const countdown = countdownRef.current?.animate(
      [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
      { duration: ROTATE_MS, easing: 'linear', fill: 'forwards' },
    );
    timer = setTimeout(switchWhenReady, ROTATE_MS);
    return () => {
      clearTimeout(timer);
      countdown?.cancel();
    };
  }, [current, selected, next, following, afterNext, showFleet]);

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
              const isTile = showFleet;
              const standby = !isTile && rover !== activeRover;
              const preview = snapshotFeeds[rover.id];
              const frame = frames[rover.id];
              const battery = isTile ? getBatteryVisual({ rover, frame }) : null;
              return (
                <div key={rover.id} ref={standby ? standbyRef : null} aria-hidden={standby}
                  className={isTile ? 'relative flex min-h-0 min-w-0 flex-col overflow-hidden border-4 bg-black' :
                    standby ? 'pointer-events-none absolute inset-0 opacity-0' : 'absolute inset-0'}
                  style={isTile ? { borderColor: normalizeRoverColor(rover.color) || '#262626' } : undefined}
                >
                  <div className="relative flex h-full min-h-0 flex-1 items-center justify-center overflow-hidden">
                    {isTile ? (
                      preview?.objectUrl ? (
                        <img src={preview.objectUrl} alt={rover.name || rover.id} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-sm text-slate-300">{preview?.error ? 'Preview unavailable' : 'Waiting for frame…'}</span>
                      )
                    ) : (
                      <RoverMediaPlayer
                        roverId={rover.id}
                        monitorViewing={!standby}
                        forceMute={standby}
                        pauseVideoWhenHidden={false}
                        videoMode={canSpectateVideo ? 'whep' : 'snapshot'}
                        label={rover.name || rover.id}
                        sensors={frame?.sensors || null}
                      />
                    )}
                    <RoverHelpOverlay active={Boolean(rover.needsHelp)} />
                  </div>
                  {isTile && (
                    <div className="relative flex shrink-0 items-center justify-between gap-1 bg-black px-1 py-0.5 text-[clamp(16px,4.5vmin,36px)] font-bold leading-tight">
                      {battery?.available && <BatteryBar visual={battery} />}
                      <span className="relative z-10 truncate rounded-sm px-1" style={displayDriverNameStyle(rover.color)}>
                        {rover.name || rover.id}
                      </span>
                      <span className="relative z-10 shrink-0 px-1 tabular-nums">
                        {battery?.available ? `${battery.percentDisplay}%` : '-'}
                      </span>
                    </div>
                  )}
                </div>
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
          <MiniPtzUserColumn label={ptzOperatorLabel} />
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
