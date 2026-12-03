// PTZ Spectator Card
// Purpose: Adds the single room PTZ camera to the spectator rover grid.
// Scope: Uses live WHEP only when the server authorizes this socket; otherwise
// falls back to the PTZ snapshot feed that remote spectators are allowed to see.
import SpectatorQueueHud from '../../../components/HudOverlays/SpectatorQueueHud.jsx';
import { useSharedClock } from '../../../hooks/useSharedClock.js';
import PtzLiveVideo from '../../../components/PtzLiveVideo/index.jsx';
import { useSessionSelector } from '../../../context/SessionContext.jsx';
import { PTZ_CAMERA_ID, usePtzCameraSnapshots } from '../../../hooks/usePtzCameraSnapshot.js';

const playbackStatusClass = 'truncate bg-zinc-900 px-1 py-0.5 text-[0.65rem] text-slate-300';

function TurnRemaining({ deadline }) {
  const now = useSharedClock(1000, Boolean(deadline));
  if (!deadline) return null;
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return <span className="tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>;
}

function isSpotlightOn(light = {}) {
  if (typeof light?.on === 'boolean') return light.on;
  const raw = light?.state;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    return !['', '0', 'off', 'false'].includes(normalized);
  }
  return Boolean(Number(raw));
}

function normalizeInfraredMode(mode) {
  const normalized = String(mode || '').trim().toLowerCase();
  if (normalized === 'on') return 'On';
  if (normalized === 'off') return 'Off';
  return 'Auto';
}

function InfoRow({ label, value, tone = '' }) {
  return (
    <div className="flex items-center justify-between gap-1">
      <span className="text-slate-400">{label}</span>
      <span className={`min-w-0 truncate ${tone || 'text-slate-100'}`}>{value}</span>
    </div>
  );
}

function formatPublisherProgress(progress = null) {
  /*
    Keep the spectator card dense, but expose enough ffmpeg progress to tell if
    the PTZ transcoder is running behind when the live feed looks delayed.
  */
  if (!progress) return null;
  return [
    progress.fps ? `fps ${progress.fps}` : null,
    progress.speed ? `speed ${progress.speed}` : null,
    progress.drop_frames ? `drop ${progress.drop_frames}` : null,
  ].filter(Boolean).join(' | ');
}

function PtzSnapshotFallback({ label, source }) {
  const snapshotFeeds = usePtzCameraSnapshots([PTZ_CAMERA_ID], { enabled: true });
  const snapshot = snapshotFeeds[PTZ_CAMERA_ID] || null;
  return (
    <div className="contents">
      {snapshot?.objectUrl ? (
        <img src={snapshot.objectUrl} alt={label} className="h-full w-full object-contain" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
          {snapshot?.error || source?.error || 'Waiting for PTZ snapshot...'}
        </div>
      )}
      <div className={playbackStatusClass}>
        <div className="flex flex-col gap-0.5 leading-none">
          <span>Status: {snapshot?.status || 'snapshot'}</span>
        </div>
      </div>
    </div>
  );
}

function PtzLiveOrSnapshot({ label }) {
  const isExternalSpectatorSnapshotOnly = useSessionSelector((state) =>
    state.session?.role === 'spectator' &&
    state.session?.isLocalNetwork === false &&
    state.session?.bandwidthSavings?.externalSpectatorVideo === 'snapshots',
  );
  /*
    PTZ live authorization is server-owned, but the spectator page knows when
    the configured outcome is snapshot-only. Rendering the fallback directly
    avoids a guaranteed denied WHEP request for every external spectator card.
  */
  if (isExternalSpectatorSnapshotOnly) {
    return <PtzSnapshotFallback label={label} source={null} />;
  }
  return (
    <PtzLiveVideo
      enabled
      statusClassName={playbackStatusClass}
      startMuted
      className="contents"
      fallback={({ source }) => <PtzSnapshotFallback label={label} source={source} />}
    />
  );
}

export default function PtzSpectatorCard() {
  const ptz = useSessionSelector((state) => state.session?.ptzCamera || null);
  if (!ptz?.enabled) return null;

  const publisher = ptz?.publisher || {};
  const publisherStatus = publisher.running
    ? 'running'
    : publisher.restartAt
      ? 'restarting'
      : publisher.lastEvent || 'stopped';
  const publisherProgress = formatPublisherProgress(publisher.progress);
  const label = ptz?.name || 'PTZ Camera';

  const operator = ptz.turn?.queue?.find(entry => entry.socketId === ptz.turn.currentId)?.name || 'Idle';
  const spotlight = isSpotlightOn(ptz.light);
  const infrared = normalizeInfraredMode(ptz.ir?.state);

  return (
    <article aria-label={label} className="grid aspect-4/3 w-full min-w-0 self-start grid-rows-[75%_auto_minmax(0,1fr)] overflow-hidden rounded-sm border-2 border-sky-700 bg-black">
      {/* The widescreen picture uses three quarters of a 4:3 tile's height. Both
          playback modes place their status in the next grid row, below the image. */}
      <PtzLiveOrSnapshot label={label} />
      <div className="grid min-h-0 grid-cols-2 content-start items-start gap-x-2 overflow-y-auto bg-zinc-900 px-1 py-0.5 text-xs">
        <div className="min-w-0">
          <strong>{label}</strong>
          <div className="flex justify-between gap-1"><span className="truncate">{operator}</span><TurnRemaining deadline={ptz.turn?.deadline} /></div>
          <SpectatorQueueHud turn={ptz.turn} />
        </div>
        <div className="min-w-0">
          <InfoRow label="Spotlight" value={spotlight ? 'On' : 'Off'} tone={spotlight ? 'text-amber-300' : 'text-slate-300'} />
          <InfoRow label="Infrared" value={infrared} tone={infrared === 'On' ? 'text-emerald-300' : 'text-slate-300'} />
          <InfoRow label="Transcoder" value={publisherStatus} tone={publisher.running ? 'text-emerald-300' : 'text-amber-300'} />
          {publisherProgress && <p className="mt-1 text-slate-300">{publisherProgress}</p>}
          {publisher.lastStderr && <p className="line-clamp-2 wrap-break-word font-mono text-[0.65rem] text-slate-300" title={publisher.lastStderr}>{publisher.lastStderr}</p>}
        </div>
      </div>
    </article>
  );
}
