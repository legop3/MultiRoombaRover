// Gamepad Mapping Settings
// Purpose: Controller settings card: pick a controller, calibrate it, and bind its inputs to actions.
import { useMemo, useState } from 'react';
import { describeController, formatControllerBinding } from '../../../core/controls/inputs/controllerLabels.js';
import { computeGamepadOutputs } from '../../../core/controls/inputs/gamepadBindings.js';
import CardFrame from '../../../ui/CardFrame.jsx';
import SettingsGroupLabel from '../SettingsGroupLabel.jsx';
import CalibrationSection from './CalibrationSection.jsx';
import DiagnosticsSection from './DiagnosticsSection.jsx';
import MappingRow from './MappingRow.jsx';
import { ACTIONS } from './constants.js';
import { groupBy } from '../../../lib/groupBy.js';
import useGamepadProfileSettings from './useGamepadProfileSettings.js';

export default function GamepadMappingSettings() {
  const {
    activePad,
    captureAction,
    clearBinding,
    driveMode,
    hub,
    invertBinding,
    profile,
    resetActiveProfile,
    setActiveInstanceKey,
    setCaptureAction,
    setDriveMode,
    updateCalibration,
    updateProfile,
  } = useGamepadProfileSettings();
  const [actionFilter, setActionFilter] = useState('');

  const grouped = useMemo(() => {
    const query = actionFilter.trim().toLowerCase();
    /* Only the active steering scheme is shown. Keeping inactive track/stick bindings out of the
       mapping list prevents operators from tuning controls that currently have no runtime effect. */
    const modeActions = ACTIONS.filter(
      (action) => !action.driveMode || action.driveMode === driveMode,
    );
    const visibleActions = query
      ? modeActions.filter((action) => `${action.label} ${action.section}`.toLowerCase().includes(query))
      : modeActions;
    return groupBy(visibleActions, 'section');
  }, [actionFilter, driveMode]);

  const outputs = useMemo(
    () => (activePad ? computeGamepadOutputs(activePad, profile) : null),
    [activePad, profile],
  );

  const isActionLive = (actionId) => {
    if (!outputs) return false;
    if (actionId === 'drive') return Math.hypot(outputs.driveVector.x, outputs.driveVector.y) > 0.01;
    if (actionId === 'tankLeft') return Math.abs(outputs.tankTracks?.left ?? 0) > 0.01;
    if (actionId === 'tankRight') return Math.abs(outputs.tankTracks?.right ?? 0) > 0.01;
    if (actionId === 'cameraTilt') return Math.abs(outputs.cameraAxis) > 0.01;
    if (actionId === 'mainBrush') return Math.abs(outputs.auxAxis.main) > 0.01;
    if (actionId === 'sideBrush') return Math.abs(outputs.auxAxis.side) > 0.01;
    return Boolean(outputs.buttons[actionId]);
  };

  return (
    <CardFrame
      title="Controller"
      meta={activePad ? 'Move sticks or press buttons to bind' : 'Connect a controller to configure.'}
      actions={
        <button type="button" disabled={!activePad} onClick={resetActiveProfile} className="button-dark px-1 py-0.5 text-xs disabled:opacity-50">
          Reset profile
        </button>
      }
      bodyClassName="space-y-2 p-1 text-sm"
    >
      {captureAction && (
        <div className="mx-auto flex w-full max-w-lg items-center justify-between gap-1 rounded-sm bg-emerald-950/50 px-1.5 py-1 text-sm text-white">
          <span>Release controls, then move or press the input for {captureAction.label}.</span>
          <button type="button" onClick={() => setCaptureAction(null)} className="button-dark px-1 py-0.5 text-xs">
            Cancel
          </button>
        </div>
      )}

      <div className="space-y-1">
        <SettingsGroupLabel>Connected controller</SettingsGroupLabel>
        {hub.error ? (
          <p className="mx-auto w-full max-w-lg rounded-sm border border-red-500/60 bg-red-950/40 px-1.5 py-1 text-sm text-white">
            Controller access failed: {hub.error}
          </p>
        ) : hub.pads.length === 0 ? (
          <p className="mx-auto w-full max-w-lg text-sm text-white">
            {hub.supported === false
              ? 'This browser does not support controllers.'
              : 'No controller detected. Connect it, focus this page, then press a button.'}
          </p>
        ) : (
          <div className="mx-auto grid w-full max-w-lg grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 rounded-sm bg-neutral-800/80 px-1.5 py-1 text-sm max-[420px]:grid-cols-1">
            <select
              value={activePad?.instanceKey ?? ''}
              onChange={(event) => setActiveInstanceKey(event.target.value)}
              className="min-w-0 rounded-sm border border-neutral-600 bg-neutral-900 px-1 py-0.5 text-sm text-white"
            >
              {hub.pads.map((pad) => (
                <option key={pad.instanceKey} value={pad.instanceKey}>
                  {pad.id || 'Unknown controller'} (slot {pad.index + 1})
                </option>
              ))}
            </select>
            <span className="rounded-sm bg-neutral-900 px-1 py-0.5 text-xs text-white">
              {activePad?.mapping ?? 'unknown'}
            </span>
            <p className="col-span-full truncate text-xs text-slate-300" title={activePad?.id}>
              {describeController(activePad).description ?? activePad?.id}
            </p>
          </div>
        )}
      </div>

      <CalibrationSection
        profile={profile}
        driveMode={driveMode}
        onDriveModeChange={setDriveMode}
        updateCalibration={updateCalibration}
        updateProfile={updateProfile}
      />

      <div className="space-y-2">
        <label className="mx-auto block w-full max-w-lg">
          <span className="sr-only">Filter controller actions</span>
          <input
            type="search"
            value={actionFilter}
            onChange={(event) => setActionFilter(event.target.value)}
            placeholder="Find a controller action"
            className="field-input w-full px-1.5 py-1 text-sm"
          />
        </label>
        {Object.entries(grouped).map(([section, actions]) => (
          <div key={section} className="space-y-1">
            <SettingsGroupLabel>{section}</SettingsGroupLabel>
            <div className="grid gap-1">
              {actions.map((action) => {
                const binding = profile.bindings?.[action.id];
                const source = binding?.sources?.[0] ?? null;
                // The binding data is unchanged; MappingRow only changes presentation so the
                // existing capture, clear, and invert handlers continue to own behavior.
                return (
                  <MappingRow
                    key={action.id}
                    action={action}
                    source={source}
                    sourceLabel={formatControllerBinding(profile, action.id, activePad)}
                    liveValue={isActionLive(action.id)}
                    isCapturing={captureAction?.id === action.id}
                    onClear={clearBinding}
                    onCapture={setCaptureAction}
                    onInvert={invertBinding}
                    disabled={!activePad}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {activePad ? <DiagnosticsSection pad={activePad} outputs={outputs} /> : null}
    </CardFrame>
  );
}
