// Keymap Settings
// Purpose: Lets each browser change its keyboard bindings, drive speeds and camera tilt speed.
import { useCallback, useMemo } from 'react';
import { useControlActions, useControlSelector } from '../../../core/controls/index.js';
import { DEFAULT_KEYMAP } from '../../../core/controls/constants.js';
import { useSettingsNamespace } from '../../../core/settings/index.js';
import { INPUT_SETTINGS_DEFAULTS } from '../../../core/settings/namespaces.js';
import CardFrame from '../../../ui/CardFrame.jsx';
import { clampTiltSpeed, mapTiltSpeedToInterval, resolveTiltSpeed } from '../../../core/controls/inputs/tiltSpeed.js';
import { clampKeyboardSpeed } from '../../../core/controls/inputs/driveIntent.js';
import SettingsGroupLabel from '../SettingsGroupLabel.jsx';
import { groupBy } from '../../../lib/groupBy.js';
import BindingRow from './BindingRow.jsx';
import SpeedField from './SpeedField.jsx';
import { KEY_ACTIONS } from './keyActions.js';
import useKeyCapture from './useKeyCapture.js';

export default function KeymapSettings() {
  const keymap = useControlSelector((control) => control.state.keymap);
  const { updateKeyBinding, resetKeyBindings } = useControlActions();
  const { value: inputSettings, save: saveInputSettings } = useSettingsNamespace('inputs');
  const keyboardSettings = {
    ...INPUT_SETTINGS_DEFAULTS.keyboard,
    ...(inputSettings.keyboard ?? {}),
  };
  const tiltSpeed = resolveTiltSpeed(inputSettings.keyboard);
  const grouped = useMemo(() => groupBy(KEY_ACTIONS, 'group'), []);
  const { active, startCapture, cancel, captureFromEvent } = useKeyCapture((actionId, value) => {
    updateKeyBinding(actionId, value);
  });

  const currentKey = useCallback(
    (id) => keymap?.[id]?.[0] || DEFAULT_KEYMAP[id]?.[0] || '',
    [keymap],
  );

  const updateKeyboardSpeed = useCallback(
    (key, nextValue) => {
      const defaults = INPUT_SETTINGS_DEFAULTS.keyboard;
      const clamped = clampKeyboardSpeed(nextValue, defaults[key]);
      saveInputSettings((prev) => ({
        ...(prev ?? {}),
        keyboard: {
          ...(prev?.keyboard ?? defaults),
          [key]: clamped,
        },
      }));
    },
    [saveInputSettings],
  );

  const updateTiltInterval = useCallback(
    (nextValue) => {
      const defaults = INPUT_SETTINGS_DEFAULTS.keyboard;
      const clamped = clampTiltSpeed(nextValue, defaults.tiltSpeed);
      const mappedInterval = mapTiltSpeedToInterval(clamped);
      saveInputSettings((prev) => ({
        ...(prev ?? {}),
        keyboard: {
          ...(prev?.keyboard ?? defaults),
          tiltSpeed: clamped,
          tiltIntervalMs: mappedInterval,
        },
      }));
    },
    [saveInputSettings],
  );

  return (
    <CardFrame
      title="Keyboard layout"
      meta="Per-browser · click to change a binding"
      actions={
        <button type="button" onClick={() => resetKeyBindings()} className="button-dark px-1 py-0.5 text-xs">
          Reset defaults
        </button>
      }
      bodyClassName="space-y-2 p-1 text-sm"
    >
      <div className="space-y-1">
        <SettingsGroupLabel>Keyboard speeds</SettingsGroupLabel>
        {/* Speed controls remain stacked instead of becoming two columns because each slider
            needs enough width for fine adjustment and a nearby number input. */}
        <div className="grid gap-1">
          <SpeedField
            label="Base speed"
            description="Normal driving speed"
            value={keyboardSettings.baseSpeed}
            onChange={(value) => updateKeyboardSpeed('baseSpeed', value)}
          />
          <SpeedField
            label="Turbo speed"
            description="Used when holding the boost modifier"
            value={keyboardSettings.turboSpeed}
            onChange={(value) => updateKeyboardSpeed('turboSpeed', value)}
          />
          <SpeedField
            label="Precision speed"
            description="Used when holding the precision modifier"
            value={keyboardSettings.precisionSpeed}
            onChange={(value) => updateKeyboardSpeed('precisionSpeed', value)}
          />
        </div>
      </div>
      <div className="space-y-1">
        <SettingsGroupLabel>Camera tilt</SettingsGroupLabel>
        <SpeedField
          label="Tilt speed"
          description="Higher = faster when holding tilt keys"
          value={tiltSpeed}
          onChange={updateTiltInterval}
          min={1}
          max={100}
          step={1}
        />
      </div>
      <div className="space-y-2">
        {Object.entries(grouped).map(([group, actions]) => (
          <div key={group} className="space-y-1">
            <SettingsGroupLabel>{group}</SettingsGroupLabel>
            <div className="grid gap-1">
              {actions.map((action) => {
                const value = currentKey(action.id);
                const isActive = active === action.id;
                // Each action keeps the same capture behavior as before; only the row chrome
                // changes so the current binding and Change button stay visually connected.
                return (
                  <BindingRow
                    key={action.id}
                    action={action}
                    value={value}
                    isActive={isActive}
                    onCancel={() => cancel()}
                    onCaptureStart={() => startCapture(action.id)}
                    onCaptureKeyDown={(event) => captureFromEvent(action.id, event)}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </CardFrame>
  );
}
