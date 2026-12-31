// Aux Column
// Purpose: Assembles the mobile auxiliary controls column, which is the left column by default.
// Scope: Owns mobile aux/camera/headlight/laser/horn wiring while reusing desktop variation components where intended.
import { useCallback, useEffect, useRef, useState } from 'react';
import { FaBullhorn, FaCrosshairs, FaLightbulb, FaMicrophone } from 'react-icons/fa';
import './mobileControls.css';
import { useControlActions, useControlSelector } from '../../../core/controls/index.js';
import { useTelemetrySelector } from '../../../core/telemetry/TelemetryContext.jsx';
import { dockTelemetryEqual, selectDockTelemetry } from '../../../core/telemetry/telemetryViews.js';
import useCanControlRover from '../../../core/controls/useCanControlRover.js';
import HornControl from '../HornControl.jsx';
import MobileAuxButton from './MobileAuxButton.jsx';
import GPIOToggleControl from '../GPIOToggleControl.jsx';
import { AUX_ZERO } from './constants.js';
import VacuumControls from './VacuumControls.jsx';
import VerticalCameraTilt from './VerticalCameraTilt.jsx';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
import RoverAccessoryControls from '../RoverAccessoryControls/index.jsx';
import AccessoriesToggle from '../RoverAccessoryControls/AccessoriesToggle.jsx';
import useRoverAccessories from '../RoverAccessoryControls/useRoverAccessories.js';

const CAMERA_TILT_STEP_DEGREES = 0.5;
const CAMERA_TILT_PRECISION_STEP_DEGREES = 0.1;

function AuxColumnContent({ accessoriesAvailable, onShowAccessories }) {
  const roverId = useControlSelector((control) => control.state.roverId);
  const roomLightsLockedOn = useSessionSelector((state) => Boolean(state.session?.homeAssistant?.lightPolicy?.lockedOn));
  const camera = useControlSelector((control) => control.state.camera);
  const horn = useControlSelector((control) => control.state.horn);
  const headlight = useControlSelector((control) => control.pipeline?.headlight);
  const roverState = useControlSelector((control) => control.pipeline?.roverState);
  const laser = useControlSelector((control) => control.pipeline?.laser);
  const pipelineHorn = useControlSelector((control) => control.pipeline?.horn);
  const { setServoAngle, setHeadlight, setLaser, setAuxMotors, startHorn, stopHorn } = useControlActions();
  const dockTelemetry = useTelemetrySelector(roverId, selectDockTelemetry, dockTelemetryEqual);
  const canControl = useCanControlRover(roverId);
  // Turn ownership is the common mutation boundary for every control in this
  // column. Dock and OI state are applied separately only where the hardware
  // command itself depends on the Roomba being able to drive.
  const controlsDisabled = !roverId || !canControl;
  const docked = Boolean(dockTelemetry?.homeBase);
  const drivingMode = dockTelemetry?.drivingMode === true;
  const vacuumDisabled = controlsDisabled
    || docked
    || dockTelemetry.movementLocked
    || (!drivingMode && !dockTelemetry.cameraLocked);
  const activeAuxButtonRef = useRef(null);
  const cameraConfig = camera?.config;
  const cameraEnabled = Boolean(roverId && camera?.enabled && cameraConfig);
  const headlightAvailable = Boolean(roverId && headlight);
  const laserAvailable = Boolean(roverId && laser);
  const hornAvailable = Boolean(roverId && pipelineHorn);
  const hornBlocked = horn?.overheated;
  const cameraMin = typeof cameraConfig?.minAngle === 'number' ? cameraConfig.minAngle : -45;
  const cameraMax = typeof cameraConfig?.maxAngle === 'number' ? cameraConfig.maxAngle : 45;
  const cameraValue =
    typeof camera?.angle === 'number'
      ? camera.angle
      : typeof cameraConfig?.homeAngle === 'number'
        ? cameraConfig.homeAngle
        : (cameraMin + cameraMax) / 2;
  const cameraDisabled = Boolean(controlsDisabled || dockTelemetry.cameraLocked);
  /*
    The mobile tilt track shares the same precision flag as desktop tilt. This
    keeps the servo fine-step behavior tied to the selected movement mode rather
    than inventing a separate mobile-only camera setting.
  */
  const cameraTiltStep = camera?.precisionMode
    ? CAMERA_TILT_PRECISION_STEP_DEGREES
    : CAMERA_TILT_STEP_DEGREES;

  const handleHeadlightToggle = useCallback(
    (nextOn) => {
      if (!headlightAvailable || controlsDisabled) return;
      setHeadlight(nextOn);
    },
    [controlsDisabled, headlightAvailable, setHeadlight],
  );

  const handleLaserToggle = useCallback(
    (nextOn) => {
      if (!laserAvailable || controlsDisabled) return;
      setLaser(nextOn);
    },
    [controlsDisabled, laserAvailable, setLaser],
  );

  const handleHornStart = useCallback(() => {
    if (controlsDisabled) return false;
    return startHorn();
  }, [controlsDisabled, startHorn]);

  const handleAuxPress = useCallback(
    (id, values) => {
      if (vacuumDisabled) return;
      activeAuxButtonRef.current = id;
      setAuxMotors(values);
    },
    [setAuxMotors, vacuumDisabled],
  );

  const handleAuxRelease = useCallback(
    (id) => {
      if (activeAuxButtonRef.current === id) {
        activeAuxButtonRef.current = null;
        // Neutral commands must remain available after ownership or OI state is
        // lost; otherwise disabling a held control could preserve its last output.
        setAuxMotors(AUX_ZERO);
      }
    },
    [setAuxMotors],
  );

  useEffect(() => {
    if (!vacuumDisabled || activeAuxButtonRef.current === null) return;
    // Pointer cancellation is browser-dependent when a held button becomes
    // disabled. Explicitly neutralize the Roomba motors at the state boundary.
    activeAuxButtonRef.current = null;
    setAuxMotors(AUX_ZERO);
  }, [setAuxMotors, vacuumDisabled]);

  return (
    <div className="mobile-touch-control grid h-full min-h-0 w-full grid-rows-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-0.5 text-slate-100">
      <div className={`mobile-touch-control grid min-h-0 gap-0.5 ${accessoriesAvailable ? 'grid-cols-[minmax(0,1fr)_2rem]' : 'grid-cols-1'}`}>
        <VacuumControls
          disabled={vacuumDisabled}
          onPress={handleAuxPress}
          onRelease={handleAuxRelease}
        />
        {accessoriesAvailable ? (
          <AccessoriesToggle
            label="Accessories"
            ariaLabel="Show accessory controls"
            onClick={onShowAccessories}
          />
        ) : null}
      </div>
      <div className="mobile-touch-control flex min-h-0 items-stretch gap-0.5">
        {cameraEnabled ? (
          <VerticalCameraTilt
            value={cameraValue}
            min={cameraMin}
            max={cameraMax}
            step={cameraTiltStep}
            disabled={cameraDisabled}
            onChange={setServoAngle}
          />
        ) : null}
        {(headlightAvailable || laserAvailable) ? (
          <div className="mobile-touch-control flex min-h-0 flex-1 flex-col gap-0.5">
            {headlightAvailable ? (
              <GPIOToggleControl
                label="Headlight"
                icon={FaLightbulb}
                on={roverState?.headlightOn}
                disabled={controlsDisabled}
                onToggle={handleHeadlightToggle}
                heightClass="h-full"
              />
            ) : null}
            {laserAvailable ? (
              <GPIOToggleControl
                label="Laser"
                icon={FaCrosshairs}
                on={roverState?.laserOn}
                disabled={controlsDisabled || roomLightsLockedOn}
                onToggle={handleLaserToggle}
                heightClass="h-full"
              />
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="mobile-touch-control flex min-h-0 min-w-0 flex-col gap-0.5">
        {hornAvailable && <MobileMicButton roverId={roverId} />}
        {hornAvailable ? (
          <HornControl
            icon={FaBullhorn}
            disabled={controlsDisabled || hornBlocked}
            onStart={handleHornStart}
            onStop={stopHorn}
            active={horn?.active}
            heat={horn?.heat}
            defaultShowSettings={false}
            showSettingsToggle
            compactSettings
            className="min-h-0 min-w-0 flex-1"
          />
        ) : null}
      </div>
    </div>
  );
}

function MobileMicButton({ roverId }) {
  const { setMicPttActive } = useControlActions();
  const canControl = useCanControlRover(roverId);
  const allowed = useSessionSelector(({ connected, session }) => connected && Boolean(
    session?.role === 'admin' || session?.role === 'lockdown' || (session?.permissions?.['rover.transmit-microphone'] && canControl)
  ));
  const live = useSessionSelector(({ session }) => session?.roverMics?.[roverId] === 'connected');
  const held = useControlSelector(control => control.state.mic?.touchRoverId === roverId);
  const pressed = useRef(false);

  const release = useCallback(() => {
    if (!pressed.current) return;
    pressed.current = false;
    setMicPttActive(false, roverId);
  }, [roverId, setMicPttActive]);

  useEffect(() => {
    if (!allowed) release();
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('blur', release);
      release();
    };
  }, [allowed, release]);

  if (!allowed) return null;
  return (
    <div className="h-7 min-w-0 shrink-0">
      <MobileAuxButton id="rover-mic" label="Mic"
        ariaLabel={held ? (live ? 'Mic live' : 'Connecting mic') : 'Hold to talk'}
        icon={FaMicrophone} color={held ? (live ? 'border-pink-300 bg-pink-700' : 'border-amber-300 bg-amber-900') : 'border-slate-400 bg-slate-700'}
        onPress={() => {
          pressed.current = true;
          setMicPttActive(true, roverId);
        }}
        onRelease={release} />
    </div>
  );
}

function RoverAuxColumn({ roverId, layout, className }) {
  const [showAccessories, setShowAccessories] = useState(false);
  const { hasAccessories } = useRoverAccessories(roverId);

  return (
    <div className={`mobile-touch-control flex flex-col gap-0.5 ${className}`.trim()} data-mobile-layout={layout}>
      {showAccessories && hasAccessories ? (
        <div className="mobile-touch-control h-full min-h-0 overflow-hidden">
          <RoverAccessoryControls
            roverId={roverId}
            className="h-full"
            headerAction={(
              <AccessoriesToggle
                label="Back"
                ariaLabel="Return to auxiliary controls"
                compact
                onClick={() => setShowAccessories(false)}
              />
            )}
          />
        </div>
      ) : (
        <AuxColumnContent
          accessoriesAvailable={hasAccessories}
          onShowAccessories={() => setShowAccessories(true)}
        />
      )}
    </div>
  );
}

export default function AuxColumn({ layout, className = '' }) {
  const roverId = useControlSelector((control) => control.state.roverId);

  // Keying the stateful view by assignment makes every newly selected rover
  // start in the familiar Aux view. It also guarantees that an Accessories
  // view cannot remain open after changing to a rover without accessories.
  return (
    <RoverAuxColumn
      key={roverId || 'no-rover'}
      roverId={roverId}
      layout={layout}
      className={className}
    />
  );
}
