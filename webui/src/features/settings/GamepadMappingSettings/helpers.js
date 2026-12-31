// helpers
// Purpose: Defines the helpers module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { CAPTURE_AXIS_THRESHOLD, CAPTURE_BUTTON_THRESHOLD } from './constants.js';

export function groupActions(actions) {
  return actions.reduce((acc, action) => {
    const list = acc[action.section] || (acc[action.section] = []);
    list.push(action);
    return acc;
  }, {});
}

export function snapshotBaseline(pad) {
  return {
    axes: Array.from(pad.axes ?? []),
    buttons: (pad.buttons ?? []).map((btn) => ({
      pressed: Boolean(btn?.pressed),
      value: typeof btn?.value === 'number' ? btn.value : btn?.pressed ? 1 : 0,
    })),
  };
}

function detectAxisCapture(pad, baseline, action) {
  const deltas = (pad.axes ?? []).map((value, index) => ({
    index,
    delta: Math.abs((value ?? 0) - (baseline.axes?.[index] ?? 0)),
    value,
  }));
  deltas.sort((a, b) => b.delta - a.delta);
  if (action.kind === 'axisPair') {
    const top = deltas.filter((entry) => entry.delta > CAPTURE_AXIS_THRESHOLD).slice(0, 2);
    if (top.length < 2) return null;
    const orderedIndices = top.map((entry) => entry.index).sort((a, b) => a - b);
    return {
      kind: 'axisPair',
      // Browsers expose two-dimensional controls as adjacent X/Y axes. Sorting the captured pair
      // prevents whichever direction moved first from randomly swapping steering and throttle.
      x: orderedIndices[0],
      y: orderedIndices[1],
      ...(action.invertDefaults ?? {}),
    };
  }
  const match = deltas.find((entry) => entry.delta > CAPTURE_AXIS_THRESHOLD);
  if (!match) return null;
  return {
    kind: 'axis',
    index: match.index,
    ...(action.invertDefaults ?? {}),
  };
}

function detectButtonCapture(pad, baseline, action) {
  const buttons = pad.buttons ?? [];
  const newlyPressed = [];
  for (let i = 0; i < buttons.length; i += 1) {
    const btn = buttons[i];
    const value = typeof btn?.value === 'number' ? btn.value : btn?.pressed ? 1 : 0;
    const baselineValue = baseline.buttons?.[i]?.value ?? 0;
    const baselinePressed = baseline.buttons?.[i]?.pressed ?? false;
    if (!baselinePressed && (btn?.pressed || value - baselineValue > CAPTURE_BUTTON_THRESHOLD)) {
      if (action.kind === 'axis') {
        return { kind: 'buttonAxis', index: i };
      }
      newlyPressed.push({ kind: 'button', index: i });
    }
  }
  if (newlyPressed.length > 1) {
    // Capturing all buttons observed in the same frame makes intentional modifier chords possible
    // without a separate advanced editor, while a normal single press keeps the compact shape.
    return { kind: 'chord', inputs: newlyPressed };
  }
  if (newlyPressed.length === 1) return newlyPressed[0];
  const axes = pad.axes ?? [];
  for (let i = 0; i < axes.length; i += 1) {
    const value = axes[i] ?? 0;
    const delta = Math.abs(value - (baseline.axes?.[i] ?? 0));
    if (Math.abs(value) > 0.7 && delta > 0.5) {
      if (action.kind === 'axis') {
        return { kind: 'axis', index: i, ...(action.invertDefaults ?? {}) };
      }
      return { kind: 'axisButton', index: i, direction: value >= 0 ? 1 : -1, threshold: 0.6 };
    }
  }
  return null;
}

export function buildDescriptorFromCapture(pad, baseline, action) {
  if (!pad) return null;
  if (action.kind === 'axis' || action.kind === 'axisPair') {
    const axisDescriptor = detectAxisCapture(pad, baseline, action);
    if (axisDescriptor) return axisDescriptor;
  }
  return detectButtonCapture(pad, baseline, action);
}

function physicalInputKey(source) {
  /* Inversion and activation thresholds describe how an input is interpreted, not which physical
     control it is. Ignoring those fields ensures Axis 3 cannot silently own both a tank track and
     camera tilt merely because one binding happens to be inverted. */
  if (source?.kind === 'axis' || source?.kind === 'axisButton') return `axis:${source.index}`;
  if (source?.kind === 'button' || source?.kind === 'buttonAxis') return `button:${source.index}`;
  return JSON.stringify(source);
}

export function sourcesUseSamePhysicalInput(left, right) {
  if (!left || !right) return false;
  return physicalInputKey(left) === physicalInputKey(right);
}
