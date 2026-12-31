// Calibration Section
// Purpose: Deadzones, response curves, speeds and steering style for the selected controller.
import SettingsGroupLabel from '../SettingsGroupLabel.jsx';
import SelectField from './SelectField.jsx';
import SliderField from './SliderField.jsx';

const PROMPT_STYLES = [
  { value: 'auto', label: 'Automatic' },
  { value: 'xbox', label: 'Xbox' },
  { value: 'playstation', label: 'PlayStation' },
  { value: 'switch', label: 'Nintendo' },
  { value: 'standard', label: 'Generic' },
];
const STEERING_MODES = [
  { value: 'single', label: 'Single stick' },
  { value: 'tank', label: 'Tank sticks' },
];
const CAMERA_MODES = [
  { value: 'absolute', label: 'Absolute' },
  { value: 'velocity', label: 'Velocity' },
];
const RESPONSE_CURVES = [
  { value: 'linear', label: 'Linear' },
  { value: 'expo', label: 'Fine center control' },
];

export default function CalibrationSection({ profile, driveMode, onDriveModeChange, updateCalibration, updateProfile }) {
  // Resolved profiles always carry every calibration field, so no fallbacks are needed here.
  const { calibration } = profile;

  return (
    <div className="space-y-1">
      <SettingsGroupLabel>Calibration</SettingsGroupLabel>
      {/* Calibration controls stay in one stacked column because range inputs become harder to
          tune when squeezed into multiple narrow columns. */}
      <div className="grid gap-1">
        <SelectField
          label="Button prompts"
          description="Override this only when the browser reports the controller incorrectly."
          value={profile.promptStyle ?? 'auto'}
          options={PROMPT_STYLES}
          onChange={(promptStyle) => updateProfile({ promptStyle })}
        />
        <SelectField
          label="Steering mode"
          description="Tank mode controls the left and right wheels with separate stick axes."
          value={driveMode}
          options={STEERING_MODES}
          onChange={onDriveModeChange}
        />
        <SliderField
          label="Drive deadzone"
          description="Ignore small drive stick drift"
          min={0}
          max={0.6}
          step={0.01}
          value={calibration.driveDeadzone}
          onChange={(value) => updateCalibration({ driveDeadzone: value })}
        />
        <SelectField
          label="Drive response"
          options={RESPONSE_CURVES}
          value={calibration.driveCurve}
          onChange={(value) => updateCalibration({ driveCurve: value })}
        />
        <SliderField
          label="Full-stick speed"
          description="Maximum wheel output at full stick"
          min={50}
          max={500}
          step={10}
          value={calibration.baseSpeed}
          onChange={(value) => updateCalibration({ baseSpeed: value })}
        />
        <SliderField
          label="Turbo drive speed"
          description="Maximum output while holding the turbo modifier"
          min={50}
          max={500}
          step={10}
          value={calibration.turboSpeed}
          onChange={(value) => updateCalibration({ turboSpeed: value })}
        />
        {driveMode === 'single' && (
          <>
            {/* Analog-only settings are hidden in tank mode because its two D-pad camera
                directions are digital velocity inputs. The values remain saved for when the
                operator returns to single-stick steering. */}
            <SliderField
              label="Velocity camera deadzone"
              description="Absolute mode always uses a 0.01 deadzone"
              min={0}
              max={0.4}
              step={0.01}
              value={calibration.cameraDeadzone}
              onChange={(value) => updateCalibration({ cameraDeadzone: value })}
            />
            <SelectField
              label="Camera response"
              options={RESPONSE_CURVES}
              value={calibration.cameraCurve}
              onChange={(value) => updateCalibration({ cameraCurve: value })}
            />
          </>
        )}
        <SliderField
          label="Aux deadzone"
          description="Ignore small trigger noise"
          min={0}
          max={0.4}
          step={0.01}
          value={calibration.auxDeadzone}
          onChange={(value) => updateCalibration({ auxDeadzone: value })}
        />
        <SelectField
          label="Brush response"
          options={RESPONSE_CURVES}
          value={calibration.auxCurve}
          onChange={(value) => updateCalibration({ auxCurve: value })}
        />
        <SliderField
          label="Side brush scale"
          description="Scale side brush output"
          min={0.3}
          max={1}
          step={0.05}
          value={calibration.auxSideScale}
          onChange={(value) => updateCalibration({ auxSideScale: value })}
        />
        <SliderField
          label="Precision speed"
          description="Maximum drive speed while holding the precision modifier"
          min={20}
          max={250}
          step={5}
          value={calibration.precisionSpeed}
          onChange={(value) => updateCalibration({ precisionSpeed: value })}
        />
        {driveMode === 'single' && (
          <SelectField
            label="Camera mode"
            description="Absolute maps stick to angle; velocity moves over time."
            value={calibration.cameraMode}
            options={CAMERA_MODES}
            onChange={(value) => updateCalibration({ cameraMode: value })}
          />
        )}
        <SliderField
          label="Camera sensitivity"
          description="Velocity mode degrees per second"
          min={10}
          max={180}
          step={5}
          value={calibration.cameraSensitivity}
          onChange={(value) => updateCalibration({ cameraSensitivity: value })}
        />
      </div>
    </div>
  );
}
