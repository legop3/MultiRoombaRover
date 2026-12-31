// Rover Queues Panel
// Purpose: Defines the Rover Queues Panel module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useMemo, useState } from 'react';
import { useSessionActions, useSessionSelector } from '../../core/session/SessionContext.jsx';
import { useSharedClock } from '../../hooks/useSharedClock.js';
import CardFrame from '../../ui/CardFrame.jsx';
import { useConfirm } from '../../ui/Popup/useConfirm.js';
import QueueTargetRow from './QueueTargetRow.jsx';
import { trackAnalyticsEvent } from '../../core/analytics/index.js';
import { openExternalRover } from '../instances/interInstanceTransfer.js';
import { ExternalInstancesCompact, InterInstancePopup } from '../instances/InterInstancePanel/index.jsx';
import { isFeatureEnabled } from '../../lib/features.js';
import { useSettingsNamespace } from '../../core/settings/index.js';

function formatBattery(rover) {
  const percent = rover?.batteryState?.percentDisplay;
  if (percent == null) return '--';
  return `${percent}%`;
}

function batteryClass(rover) {
  if (!rover?.batteryState) return 'text-slate-400';
  if (rover.batteryState.urgentActive) return 'text-red-400';
  if (rover.batteryState.warnActive) return 'text-amber-300';
  return 'text-emerald-300';
}

export default function RoverQueuesPanel({
  title = 'Rovers',
  roster: rosterOverride = null,
  externalInstance = null,
  disabledOverlay = '',
}) {
  const confirm = useConfirm();
  const role = useSessionSelector((state) => state.session?.role || null);
  const canLeaveRover = useSessionSelector((state) => state.session?.canLeaveRover !== false);
  const localRoster = useSessionSelector((state) => state.session?.roster ?? []);
  const interInstanceEnabled = useSessionSelector((state) => isFeatureEnabled(state, 'interInstance'));
  const { value: pageSettings } = useSettingsNamespace('page', { interInstanceTransferSettings: true });
  const selfId = useSessionSelector((state) => state.session?.socketId || null);
  const assignedRoverId = useSessionSelector((state) => String(state.session?.assignment?.roverId || '').trim());
  const assignedRoverName = useSessionSelector((state) => {
    const roverId = String(state.session?.assignment?.roverId || '').trim();
    if (!roverId) return '';
    const rover = (state.session?.roster || []).find((entry) => String(entry?.id) === roverId);
    return rover?.name || roverId;
  });
  const { requestControl, rebootOwnRover } = useSessionActions();
  const [pending, setPending] = useState({});
  const [rebootPending, setRebootPending] = useState(false);
  const [interInstancePopupOpen, setInterInstancePopupOpen] = useState(false);
  const externalMode = Boolean(externalInstance);
  const externalBlocked = Boolean(externalMode && disabledOverlay);
  const includeInterInstanceSettings = pageSettings?.interInstanceTransferSettings !== false;
  const roster = Array.isArray(rosterOverride) ? rosterOverride : localRoster;

  const canRequest = useMemo(
    () => canLeaveRover && (externalMode ? !externalBlocked : role && role !== 'spectator'),
    [canLeaveRover, externalBlocked, externalMode, role],
  );
  const adminCapable = useMemo(
    () => role === 'admin' || role === 'lockdown',
    [role],
  );
  const hasDeadlines = useMemo(
    () => roster.some((rover) => rover.turn?.deadline || rover.turn?.idleDeadline),
    [roster],
  );
  /*
    Queue timers are shown in whole seconds, and several queue panels can be
    mounted across desktop/mobile/spectator layouts. Sharing the one-second
    clock keeps those labels in sync while using a single interval globally.
  */
  const now = useSharedClock(1000, hasDeadlines);

  async function handleRequest(targetRoverId) {
    if (!targetRoverId) return;
    if (!canRequest) return;
    if (externalMode) {
      /*
        External queue cards deliberately reuse the local row layout, but their
        action cannot go through this Socket.IO server. The row opens the remote
        instance and follows the saved Page setting for cookie/settings transfer
        instead of interrupting each click with a confirmation popup.
      */
      openExternalRover(externalInstance, targetRoverId, { includeSettings: includeInterInstanceSettings });
      return;
    }
    setPending((prev) => ({ ...prev, [targetRoverId]: true }));
    trackAnalyticsEvent('rover_selected', {
      roverId: targetRoverId,
      alreadySelected: assignedRoverId === String(targetRoverId),
    });
    try {
      await requestControl(targetRoverId);
    } catch (err) {
      alert(err.message);
    } finally {
      setPending((prev) => ({ ...prev, [targetRoverId]: false }));
    }
  }


  async function handleRebootOwnRover() {
    if (rebootPending) return;
    const ok = await confirm(`Reboot your rover "${assignedRoverName}" now?`, 'Reboot');
    if (!ok) return;
    setRebootPending(true);
    try {
      await rebootOwnRover();
      alert('Reboot command sent.');
    } catch (err) {
      alert(err.message);
    } finally {
      setRebootPending(false);
    }
  }

  const rebootAction =
    role !== 'spectator' && assignedRoverId ? (
      <button
        type="button"
        onClick={handleRebootOwnRover}
        disabled={rebootPending}
        className="button-dark bg-amber-700/80 text-amber-50 hover:bg-amber-600 disabled:opacity-40"
        title="Reboot your assigned rover"
      >
        {rebootPending ? 'Rebooting...' : 'Reboot My Rover'}
      </button>
    ) : null;

  const headerActions = !externalMode ? rebootAction : null;

  return (
    <>
      <CardFrame
        title={title}
        actions={headerActions}
        bodyClassName="space-y-0.5 text-sm"
      >
        <div className="relative space-y-0.5">
          {roster.length === 0 ? (
            <p className="text-sm text-slate-500">No rovers registered.</p>
          ) : (
            <ul className="space-y-0.5 text-sm">
              {roster.map((rover) => {
                const roverId = String(rover.id);
                const info = rover.turn;
                /*
                  A turn handoff and an inactivity skip are separate server
                  deadlines. Keep them separate through formatting so an idle
                  warning cannot masquerade as the length of the whole turn or
                  jump from seven seconds back to the turn countdown.
                */
                const turnDeadline = info?.deadline || null;
                const idleDeadline = info?.idleDeadline || null;
                const turnRemainingSeconds = turnDeadline
                  ? Math.max(0, Math.ceil((turnDeadline - now) / 1000))
                  : null;
                const idleRemainingSeconds = idleDeadline
                  ? Math.max(0, Math.ceil((idleDeadline - now) / 1000))
                  : null;
                const currentId = info?.currentId || null;
                const nextId = info?.nextId || null;
                const isSelfCurrent = Boolean(selfId && currentId && currentId === selfId);
                const isSelfNext = Boolean(selfId && nextId && nextId === selfId);
                const timerLabel = isSelfCurrent
                  ? [
                      turnRemainingSeconds != null ? `${turnRemainingSeconds}s left` : '',
                      idleRemainingSeconds != null ? `Idle skip in ${idleRemainingSeconds}s` : '',
                    ].filter(Boolean).join(' · ')
                  : isSelfNext && turnRemainingSeconds != null
                  ? `Your turn in ${turnRemainingSeconds}s`
                  : '';
                const isPrivateOpen = Boolean(rover?.private?.enabled && rover?.private?.open);
                const isGrantedClosedPrivate = Boolean(rover?.private?.enabled && !rover?.private?.open);
                const locked = Boolean(rover.locked);
                const lockedBlocked = locked && (externalMode || (!adminCapable && !isGrantedClosedPrivate));
                const lockLabel = rover.lockReason ? `locked: ${rover.lockReason}` : 'locked';
                const buttonLabel = pending[roverId]
                  ? '...'
                  : lockedBlocked
                  ? lockLabel
                  : externalMode
                  ? 'Open'
                  : 'Switch';
                const canClickRow = canRequest && !lockedBlocked && !pending[roverId];
                return (
                  <QueueTargetRow
                    key={rover.id}
                    target={{ ...rover, rover, roverId, id: roverId }}
                    turn={info}
                    selfId={selfId}
                    canClick={canClickRow}
                    pending={Boolean(pending[roverId])}
                    locked={locked}
                    lockedBlocked={lockedBlocked}
                    privateOpen={isPrivateOpen}
                    buttonLabel={buttonLabel}
                    batteryLabel={formatBattery(rover)}
                    batteryClassName={batteryClass(rover)}
                    timerLabel={timerLabel}
                    thumbnailUrl={externalMode ? rover?.snapshots?.latestUrl : ''}
                    onRequest={handleRequest}
                    showAction={Boolean(canRequest)}
                  />
                );
              })}
            </ul>
          )}
          {externalBlocked ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-sm bg-black/70 px-2 text-center text-sm font-semibold text-slate-100">
              {disabledOverlay}
            </div>
          ) : null}
          {!externalMode && interInstanceEnabled ? (
            <ExternalInstancesCompact onBrowse={() => setInterInstancePopupOpen(true)} />
          ) : null}
        </div>
      </CardFrame>
      {interInstancePopupOpen ? (
        /*
          The popup remains owned by the local Rover Queues panel because its
          title-bar action opens it. External queue panels never render that
          action, which prevents recursively opening browsers from remote rows.
        */
        <InterInstancePopup onClose={() => setInterInstancePopupOpen(false)} />
      ) : null}
    </>
  );
}
