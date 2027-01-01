// Replay Sources Panel
// Purpose: Lets people pick cameras, title and request a replay, and pops up the finished one.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSessionActions, useSessionSelector } from '../../../core/session/SessionContext.jsx';
import { useSocket } from '../../../core/socket/SocketContext.jsx';
import { useSharedClock } from '../../../hooks/useSharedClock.js';
import CardFrame from '../../../ui/CardFrame.jsx';
import ReplayReadyPopup from './ReplayReadyPopup.jsx';
import ReplaySourceGroup from './ReplaySourceGroup.jsx';
import useReplayOptions from './useReplayOptions.js';
import useReplaySelection from './useReplaySelection.js';

export default function ReplaySourcesPanel({
  panelId = 'replay-sources',
  defaultSelectedKey = null,
}) {
  const mode = useSessionSelector((state) => state.session?.mode || null);
  const assignmentRoverId = useSessionSelector((state) => state.session?.assignment?.roverId ?? null);
  const replayState = useSessionSelector((state) => state.session?.replay || null);
  const replayStatus = replayState?.status;
  const socket = useSocket();
  const { grouped, selected, selectedSet, toggleKey } = useReplaySelection({ assignmentRoverId, defaultSelectedKey });
  const { triggerReplay } = useSessionActions();
  const {
    title,
    setTitle,
    defaultTitle,
    includeSidebar,
    setIncludeSidebar,
  } = useReplayOptions({ panelId, assignmentRoverId });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [panelReplay, setPanelReplay] = useState(null);
  const showPanelReplay = Boolean(panelReplay?.url);

  useEffect(() => {
    const handleReplayReady = (replay = {}) => {
      if (!replay?.url) return;
      /*
        A replay popup is an event owned by the lifetime of this mounted panel,
        not retained application history. Listening to the live socket event
        means a ready replay opens immediately, while switching tabs away and
        back cannot replay an event that happened before the new mount.
      */
      setPanelReplay(replay);
    };

    socket.on('replay:ready', handleReplayReady);
    return () => socket.off('replay:ready', handleReplayReady);
  }, [socket]);

  const cooldownNow = useSharedClock(1000, Boolean(replayState?.lastTriggeredAt));
  const remainingMs = replayState?.lastTriggeredAt
    ? Math.max(0, replayState.lastTriggeredAt + replayState.cooldownMs - cooldownNow)
    : 0;
  const atJobLimit = replayState?.atJobLimit === true;
  const replaySourceKeys = replayState?.activeSourceKeys;
  const activeSourceKeys = useMemo(() => new Set(replaySourceKeys || []), [replaySourceKeys]);
  const replayDisabled = busy || mode === 'lockdown' || remainingMs > 0 || atJobLimit || !selected.length;
  const replayStatusText = replayStatus?.status
    ? replayStatus.status === 'failed' && replayStatus.message
      ? replayStatus.message
      : `Replay ${replayStatus.status}${replayStatus.title ? `: ${replayStatus.title}` : ''}`
    : null;
  const handleReplay = useCallback(async () => {
    if (replayDisabled) return;
    setBusy(true);
    setError(null);
    try {
      const payload = selected.map((key) => {
        const [type, id] = key.split(':');
        return { type, id };
      });
      const resolvedTitle = String(title || '').trim() || defaultTitle;
      await triggerReplay({ sources: payload, title: resolvedTitle, includeSidebar });
      /*
        Do not set panel-local success state after acknowledgement. The server
        broadcasts the authoritative accepted/building/uploading/ready stages,
        and every replay panel renders that one shared status progression.
      */
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, [defaultTitle, includeSidebar, replayDisabled, selected, title, triggerReplay]);

  return (
    <div className="relative">
      {showPanelReplay ? (
        <div className="absolute bottom-[calc(100%+0.125rem)] left-1/2 z-70 w-[min(20rem,calc(100vw-1rem))] -translate-x-1/2">
          <ReplayReadyPopup
            replay={panelReplay}
            variant="floating-panel"
            onClose={() => setPanelReplay(null)}
          />
        </div>
      ) : null}
      <CardFrame title="Replay Sources" bodyClassName="space-y-0.5 text-sm">
        {/* Both source lists are intentionally compact enough to share the
            current desktop sidebar. They only collapse when the card becomes
            narrower than the supported new-drive desktop column. */}
        <div className="grid grid-cols-2 gap-0.5 @max-[15rem]:grid-cols-1">
          <ReplaySourceGroup title="Rovers" items={grouped.rovers} selectedSet={selectedSet} activeSourceKeys={activeSourceKeys} onToggle={toggleKey} />
          <ReplaySourceGroup title="Room Cams" items={grouped.rooms} selectedSet={selectedSet} activeSourceKeys={activeSourceKeys} onToggle={toggleKey} />
        </div>
        <div className="space-y-0.5">
          {error ? <div className="text-xs text-amber-400">{error}</div> : null}
          {replayStatusText ? (
            <div className={`text-xs ${replayStatus.status === 'failed' ? 'text-amber-400' : 'text-emerald-300'}`}>
              {replayStatusText}
            </div>
          ) : null}
          <div className="flex items-center gap-0.5">
            <label className="surface shrink-0 text-xs" htmlFor={`${panelId}-title`}>
              Replay title:
            </label>
            {/* The label has fixed-width content, while the input owns the remaining row space.
                This keeps the title control compact without making the input compete with
                other controls or wrapping unpredictably on narrow panel layouts. */}
            <input
              id={`${panelId}-title`}
              type="text"
              className="field-input min-w-0 flex-1 text-xs"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent?.isComposing) return;
                event.preventDefault();
                handleReplay();
              }}
              placeholder={defaultTitle}
              maxLength={120}
            />
          </div>
          <div className="flex items-center gap-0.5">
            <label className="surface flex shrink-0 items-center gap-0.5 text-xs">
              <input
                type="checkbox"
                checked={includeSidebar}
                onChange={(event) => setIncludeSidebar(event.target.checked)}
                className="accent-emerald-400"
              />
              <span>Sidebar</span>
            </label>
            {/* The sidebar toggle is stable-width, so the replay button can expand into the
                rest of the row and preserve the compact two-row control layout. */}
            <button
              type="button"
              className="button-dark min-w-0 flex-1 text-xs disabled:opacity-40"
              onClick={handleReplay}
              disabled={replayDisabled}
            >
              {atJobLimit ? 'Replay (limit reached)' : remainingMs > 0 ? `Replay (${Math.ceil(remainingMs / 1000)}s)` : busy ? 'Replay…' : 'Replay'}
            </button>
          </div>
        </div>
      </CardFrame>
    </div>
  );
}
