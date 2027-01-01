// Gamepad Motor Outputs
// Purpose: Combines the brush and vacuum triggers and buttons into one motor command.
export function computeGamepadAuxMotors(outputs, reversed, calibration) {
  if (outputs.buttons.allAux || outputs.buttons.auxAllForward) {
    return { main: 127, side: 127, vacuum: 127 };
  }
  const auxSideScale = calibration?.auxSideScale ?? 0.55;
  const mainMagnitude = Math.round(Math.min(Math.abs(outputs.auxAxis.main), 1) * 127);
  const sideMagnitude = Math.round(Math.min(Math.abs(outputs.auxAxis.side), 1) * 127);
  const main = reversed.main ? -mainMagnitude : mainMagnitude;
  const side = reversed.side
    ? -Math.round(sideMagnitude * auxSideScale)
    : Math.round(sideMagnitude * auxSideScale);
  /* Digital bindings intentionally override proportional axes. This mirrors keyboard aux
     precedence exactly while preserving the controller-friendly analog defaults. */
  return {
    main: outputs.buttons.auxMainForward
      ? 127
      : outputs.buttons.auxMainReverse
      ? -127
      : outputs.auxAxis.main !== 0
      ? main
      : 0,
    side: outputs.buttons.auxSideForward
      ? 127
      : outputs.buttons.auxSideReverse
      ? -70
      : outputs.auxAxis.side !== 0
      ? side
      : 0,
    vacuum: (outputs.buttons.vacuum || outputs.buttons.auxVacuumFast)
      ? 127
      : outputs.buttons.auxVacuumSlow
      ? 50
      : 0,
  };
}
