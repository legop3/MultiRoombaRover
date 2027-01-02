// Rover Media Player
// Purpose: Shows a rover's live video or snapshot fallback together with its audio and connection status.
import { useEffect, useMemo, useRef } from 'react';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
import { useSettingsNamespace } from '../../../core/settings/index.js';
import { getVideoFilterStyle } from '../../../lib/videoFilters.js';
import { useRoverSnapshots } from '../useSnapshotFeeds.js';
import { useVideoRequests } from '../useVideoRequests.js';
import useSstvListener from '../../audio/sstv/useSstvListener.js';
import useAudioDebugLog from './useAudioDebugLog.js';
import useDedicatedAudio from './useDedicatedAudio.js';
import useRoverAudioGain from './useRoverAudioGain.js';
import useRoverVideoPlayback from './useRoverVideoPlayback.js';
import useVisibilityGate from '../useVisibilityGate.js';

function hasRoverAudioCapture(rover) {
  // The browser asks for the separate "<rover>-audio" WHEP source only when
  // roverd's media config says the microphone publisher is enabled and has a
  // concrete publish URL. That keeps UI media setup aligned with the daemon
  // config instead of probing for streams that should not exist.
  return Boolean(rover?.media?.audioCapture?.enabled && rover?.media?.audioCapture?.publishUrl);
}

function describePlayback(url, status, detail) {
  if (!url) return 'waiting';
  if (status === 'error') return `Error: ${detail || 'unknown'}`;
  return detail ? `${status} (${detail})` : status;
}

export default function RoverMediaPlayer({
  roverId = null,
  videoMode = null,
  monitorViewing = true,
  label,
  forceMute = false,
  sensors,
  pauseVideoWhenHidden = null,
}) {
  const assignedRoverId = useSessionSelector((state) => state.session?.assignment?.roverId ?? null);
  const effectiveRoverId = roverId ?? assignedRoverId;
  const mode = useSessionSelector((state) => state.session?.mode || null);
  const configuredPauseHiddenRoverVideo = useSessionSelector(
    /*
      The server-normalized session policy is the browser source of truth. An
      exact true check also preserves the requested off-by-default behavior
      during initial session loading or when connected to an older payload.
    */
    (state) => state.session?.bandwidthSavings?.pauseHiddenRoverVideo === true,
  );
  const rosterEntry = useSessionSelector((state) =>
    effectiveRoverId && Array.isArray(state.session?.roster)
      ? state.session.roster.find((item) => String(item.id) === String(effectiveRoverId)) || null
      : null,
  );
  const hasAudio = hasRoverAudioCapture(rosterEntry);
  /*
    A surface-level override is retained for intentional exceptions. /mini sets
    false explicitly because its carousel depends on hidden players remaining
    warm; every normal player follows the server-configured bandwidth policy.
  */
  const shouldPauseVideoWhenHidden =
    typeof pauseVideoWhenHidden === 'boolean'
      ? pauseVideoWhenHidden
      : configuredPauseHiddenRoverVideo;
  const { containerRef, isVisible: isVideoVisible } = useVisibilityGate(
    shouldPauseVideoWhenHidden,
  );
  const autoVideoEnabled = videoMode ? videoMode === 'whep' : true;
  const autoAudioEnabled = hasAudio;
  const autoVideoEntries = useMemo(
    () =>
      effectiveRoverId && autoVideoEnabled
        ? [{ type: 'rover', id: effectiveRoverId, key: effectiveRoverId }]
        : [],
    [effectiveRoverId, autoVideoEnabled],
  );
  const autoAudioEntries = useMemo(
    () =>
      effectiveRoverId && autoAudioEnabled
        ? [{ type: 'rover', id: `${effectiveRoverId}-audio`, key: `${effectiveRoverId}-audio` }]
        : [],
    [effectiveRoverId, autoAudioEnabled],
  );
  /*
    Video and audio requests must be separate here. A single combined request
    list would discard the dedicated audio session whenever visibility disables
    video, even though the rover publishes audio as an independent stream.
  */
  const autoVideoSources = useVideoRequests(autoVideoEntries, {
    enabled: Boolean(effectiveRoverId && autoVideoEnabled && isVideoVisible),
    version: mode,
  });
  const autoAudioSources = useVideoRequests(autoAudioEntries, {
    enabled: Boolean(effectiveRoverId && autoAudioEnabled),
    version: mode,
  });
  const resolvedSessionInfo =
    effectiveRoverId ? autoVideoSources[effectiveRoverId] || null : null;
  const resolvedAudioSessionInfo =
    effectiveRoverId && hasAudio ? autoAudioSources[`${effectiveRoverId}-audio`] || null : null;
  const autoSnapshots = useRoverSnapshots(effectiveRoverId ? [effectiveRoverId] : [], {
    /* Snapshot delivery is video traffic too, so it follows the same visibility gate as WHEP. */
    enabled: Boolean(effectiveRoverId && isVideoVisible && !resolvedSessionInfo?.url),
    version: mode,
  });
  const resolvedSnapshotFeed =
    effectiveRoverId ? autoSnapshots[effectiveRoverId] || null : null;
  const resolvedLabel =
    label || rosterEntry?.name || (effectiveRoverId ? `Rover ${effectiveRoverId}` : 'Rover');
  const hasDedicatedAudio = Boolean(resolvedAudioSessionInfo?.url);
  const usingSnapshot = videoMode === 'snapshot' || (!videoMode && !resolvedSessionInfo?.url);
  const audioRef = useRef(null);
  const audioGain = useRoverAudioGain(effectiveRoverId, sensors);
  const logAudio = useAudioDebugLog({
    audioRef,
    label: resolvedLabel,
    state: { hasDedicatedAudio, audioUrl: resolvedAudioSessionInfo?.url || null, ...audioGain },
  });

  useEffect(() => {
    logAudio('settings/update');
  }, [logAudio]);

  const { videoRef, videoStatus, videoDetail, videoMuted } = useRoverVideoPlayback({
    forceMute,
    hasDedicatedAudio,
    isVisible: isVideoVisible,
    logAudio,
    monitorViewing,
    networkSource: effectiveRoverId,
    source: resolvedSessionInfo,
    usingSnapshot,
  });
  const audio = useDedicatedAudio({
    audioRef,
    gain: audioGain.effectiveRoverGain,
    logAudio,
    networkSource: effectiveRoverId,
    source: resolvedAudioSessionInfo,
  });
  useSstvListener({ audioRef, active: hasDedicatedAudio, roverId: effectiveRoverId });

  const { value: videoSettings } = useSettingsNamespace('video');
  const videoFilterStyle = getVideoFilterStyle(videoSettings.colorFilter);
  const mediaStyle = videoFilterStyle
    ? {
        // Apply the filter only to the camera pixels. The parent overlays remain unfiltered so
        // telemetry, chat, and warning text do not lose contrast or inherit the green tint.
        filter: videoFilterStyle,
      }
    : undefined;

  const snapshotStatus = resolvedSnapshotFeed?.error
    ? `Error: ${resolvedSnapshotFeed.error}`
    : resolvedSnapshotFeed?.objectUrl
    ? 'snapshot'
    : resolvedSnapshotFeed?.status || 'waiting';
  const renderedStatus = usingSnapshot
    ? snapshotStatus
    : describePlayback(resolvedSessionInfo?.url, videoStatus, videoDetail);
  const renderedAudioStatus = resolvedAudioSessionInfo?.error
    ? `Error: ${resolvedAudioSessionInfo.error}`
    : describePlayback(resolvedAudioSessionInfo?.url, audio.status, audio.detail);
  const showConnectingOverlay =
    !usingSnapshot &&
    !resolvedSessionInfo?.error &&
    videoStatus !== 'playing';

  return (
    <div ref={containerRef} className="relative h-full w-full">
      {usingSnapshot ? (
        resolvedSnapshotFeed?.objectUrl ? (
          <img
            src={resolvedSnapshotFeed.objectUrl}
            alt={resolvedLabel}
            className="h-full w-full object-contain"
            style={mediaStyle}
            draggable={false}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-sm text-slate-300">
            Waiting for frame…
          </div>
        )
      ) : (
        <video
          ref={videoRef}
          muted={videoMuted}
          playsInline
          autoPlay
          controls={false}
          className="h-full w-full object-contain"
          style={mediaStyle}
        />
      )}
      {showConnectingOverlay ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/45">
          <div className="rounded-sm border border-slate-500/70 bg-black/70 px-3 py-1 text-sm font-semibold text-slate-100">
            Connecting to video....
          </div>
        </div>
      ) : null}
      <audio ref={audioRef} autoPlay hidden />
      {/* Connection diagnostics remain readable without competing with rover controls,
          safety warnings, or the primary HUD layered above the media player. */}
      <div className="pointer-events-none absolute left-1 top-1 z-0 font-medium text-slate-100 opacity-50 text-[0.65rem]">
        <div className="flex flex-col gap-0.5 leading-none">
          <span>Status: {renderedStatus}</span>
          <span>Audio: {renderedAudioStatus}</span>
        </div>
      </div>
    </div>
  );
}
