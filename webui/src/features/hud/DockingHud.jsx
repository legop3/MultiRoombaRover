// New Generation Docking HUD
// Purpose: Provides a single low-friction transition between docked, driving, and manual docking.
// Scope: Owns presentation and the existing manual-assist lifecycle for the current driver HUD;
// the archived desktop layout retains its previous DriveDockAction behavior.
import { useCallback, useState } from 'react';
import { useControlActions } from '../../core/controls/index.js';
import ControlHint from '../../ui/ControlHint/index.jsx';
import { useTelemetrySelector } from '../../core/telemetry/TelemetryContext.jsx';
import { dockTelemetryEqual, selectDockTelemetry } from '../../core/telemetry/telemetryViews.js';
import { useSettingsNamespace } from '../../core/settings/index.js';
import useCanControlRover from '../../core/controls/useCanControlRover.js';
import { useLayout } from '../../core/LayoutContext.jsx';
import { useSessionSelector } from '../../core/session/SessionContext.jsx';
import usePodVisibility from './CornerPods/usePodVisibility.js';
import DockedAction from './docking/DockedAction.jsx';
import StartDrivingAction from './docking/StartDrivingAction.jsx';
import DockAssistAction from './docking/DockAssistAction.jsx';
import UndockTransitionGhost from './docking/UndockTransitionGhost.jsx';

export default function DockingHud({ roverId }) {
  const layout = useLayout();
  const actions = useControlActions();
  const dockTelemetry = useTelemetrySelector(roverId, selectDockTelemetry, dockTelemetryEqual);
  const canControl = useCanControlRover(roverId);
  const batteryState = useSessionSelector((state) => {
    const rover = (state.session?.roster || []).find((entry) => String(entry.id) === String(roverId));
    return rover?.batteryState || null;
  });
  // DockingHud already owns the canonical desktop docking action, so battery urgency only
  // changes that action's emphasis and wording instead of introducing a competing button.
  const batterySeverity = batteryState?.urgentActive ? 'urgent' : batteryState?.warnActive ? 'low' : null;
  const { value: podSettings } = useSettingsNamespace('newdrivePods');
  const [dockExpansionOpen, setDockExpansionOpen] = usePodVisibility('dockAssist', true);
  // The action name is presentation state as well as busy state. Keeping the
  // reason prevents a passive, already-undocked rover from ever saying "Undocking".
  const [showUndockTransition, setShowUndockTransition] = useState(false);

  const docked = Boolean(dockTelemetry?.homeBase);
  const autoDocking = dockTelemetry.autoDocking === true;
  // Passive and stationary is a valid post-reboot state, not necessarily seeking.
  // Offer the drive action independently, but never infer it from missing telemetry.
  const needsDrivingMode = dockTelemetry.homeBase === false && dockTelemetry.drivingMode === false;
  const pendingAction = (dockTelemetry.dockingPhase === 'undocking') ? (docked ? 'undocking' : 'resuming') : null;
  const pending = pendingAction !== null;
  /* Mobile already presents its own touch-oriented driving controls. The docked
     action therefore keeps its plain-language instruction without advertising a
     keyboard shortcut that is irrelevant on that layout. */
  const driveKeyLabel = layout === 'desktop' ? <ControlHint actionId="driveMacro" /> : '';
  const dockKeyLabel = layout === 'desktop' ? <ControlHint actionId="dockMacro" /> : '';
  const batteryPodOpen = podSettings?.battery !== false;
  // The camera arc is the shared circular-pod reference size. Keep the dock expansion flush
  // against the battery shell after enlarging that gauge to the same 8.5-rem footprint.
  const cornerOffsetClass = batteryPodOpen ? 'right-34' : 'right-0';
  const [previousDocked, setPreviousDocked] = useState(docked);
  const finishUndockTransition = useCallback(() => setShowUndockTransition(false), []);

  // Presentation-only transition; mounting with an undocked rover does not animate.
  if (previousDocked !== docked) {
    setPreviousDocked(docked);
    setShowUndockTransition(!docked);
  }

  const startDriving = () => {
    if (!roverId || pending || !canControl) return;
    actions.undock();
  };
  const startDocking = () => {
    if (!roverId || pending || !canControl) return;
    actions.sendCommand('enterDocking');
  };

  return (
    <>
      {/* Entering driving mode uses a lighter blocking shield. The ordinary
          docked shield lives inside DockedAction because the new Hide control
          must dismiss the prompt and its dimming as one coherent surface. */}
      <div
        className={`absolute inset-0 z-25 transition-all duration-300 ${
          needsDrivingMode || autoDocking || pendingAction === 'resuming'
              ? 'pointer-events-auto bg-black/55 opacity-100'
              : 'pointer-events-none opacity-0'
        }`}
        aria-hidden="true"
      />

      {docked || pendingAction === 'undocking' ? (
        <DockedAction
          key={roverId}
          driveKeyLabel={driveKeyLabel}
          pending={pendingAction === 'undocking'}
          controlsDisabled={!canControl}
          error={dockTelemetry.dockingError}
          onUndock={startDriving}
        />
      ) : needsDrivingMode || autoDocking || pendingAction === 'resuming' ? (
        <StartDrivingAction
          autoDocking={autoDocking}
          driveKeyLabel={driveKeyLabel}
          pending={pendingAction === 'resuming'}
          controlsDisabled={!canControl}
          error={dockTelemetry.dockingError}
          onResumeDriving={startDriving}
        />
      ) : (
        <>
          {dockTelemetry.cameraLocked ? (
            /* Dock assist needs the unobscured camera image. A thin cyan frame communicates the
                temporary mode without adding another instruction surface over the video. */
            <div className="pointer-events-none absolute inset-0 z-50 ring-8 ring-inset ring-cyan-200/90" aria-hidden="true" />
          ) : null}
          {/* Desktop keeps the compact corner entry point. Mobile starts assist from
              its dedicated control column, but once active it still mounts this component
              so the centered camera instruction and cancel action remain available. */}
          {layout === 'desktop' || dockTelemetry.cameraLocked || dockTelemetry.dockingError ? (
            <DockAssistAction
              active={dockTelemetry.cameraLocked}
              pending={pending}
              controlsDisabled={!canControl}
              error={dockTelemetry.dockingError}
              dockKeyLabel={dockKeyLabel}
              onDock={startDocking}
              onCancel={() => actions.sendCommand('cancelDocking')}
              cornerOffsetClass={cornerOffsetClass}
              open={dockExpansionOpen}
              onOpenChange={setDockExpansionOpen}
              batterySeverity={batterySeverity}
            />
          ) : null}
          {showUndockTransition ? <UndockTransitionGhost onFinish={finishUndockTransition} /> : null}
        </>
      )}
    </>
  );
}
