// Gamepad Activity
// Purpose: Tells deliberate controller use apart from stick drift, and a released controller from a held one.
const CONTROLLER_ACTIVITY_AXIS_MIN = 0.24;
const CONTROLLER_ACTIVITY_AXIS_DELTA = 0.08;

export function hasMeaningfulControllerChange(pad, previous) {
  if (!previous) {
    return pad.buttons.some((button) => button.pressed) ||
      pad.axes.some((axis) => Math.abs(axis) >= CONTROLLER_ACTIVITY_AXIS_MIN);
  }
  const buttonPressed = pad.buttons.some(
    (button, index) => button.pressed && !previous.buttons?.[index]?.pressed,
  );
  if (buttonPressed) return true;
  return pad.axes.some((axis, index) => {
    const oldAxis = previous.axes?.[index] ?? 0;
    return Math.abs(axis) >= CONTROLLER_ACTIVITY_AXIS_MIN &&
      Math.abs(axis - oldAxis) >= CONTROLLER_ACTIVITY_AXIS_DELTA;
  });
}

export function isControllerNeutral(pad) {
  return !pad.buttons.some((button) => button.pressed || button.value > 0.1) &&
    !pad.axes.some((axis) => Math.abs(axis) > 0.2);
}
