// Gamepad Profiles
// Purpose: Identifies controllers and builds the saved per-controller profile used for each one.
export function getPadSignature(pad) {
  if (!pad) return 'unknown::none::0::0';
  const id = pad.id || 'unknown';
  const mapping = pad.mapping || 'none';
  const axes = Array.isArray(pad.axes) ? pad.axes.length : 0;
  const buttons = Array.isArray(pad.buttons) ? pad.buttons.length : 0;
  return `${id}::${mapping}::${axes}::${buttons}`;
}

function cloneProfile(profile) {
  return JSON.parse(JSON.stringify(profile ?? {}));
}

export function createProfileForPad(pad, baseProfile) {
  const profile = cloneProfile(baseProfile);
  profile.meta = {
    id: pad?.id ?? 'Unknown',
    mapping: pad?.mapping ?? 'none',
    axes: pad?.axes?.length ?? 0,
    buttons: pad?.buttons?.length ?? 0,
  };
  return profile;
}

export function resolveGamepadProfile(profile, defaults) {
  /*
    Profiles are persisted independently per controller. Merge at the binding and calibration
    levels so adding a newly supported logical action immediately gives existing controllers a
    usable default without overwriting any binding the user deliberately customized.
  */
  const base = defaults ?? {};
  const current = profile ?? {};
  const requiresBehaviorUpgrade = current.behaviorVersion !== base.behaviorVersion;
  return {
    ...base,
    ...current,
    behaviorVersion: base.behaviorVersion,
    /* Old detector-specific prompt values are invalid for the replacement library. Returning to
       automatic detection ensures a previously selected workaround cannot mask the real device. */
    promptStyle: requiresBehaviorUpgrade ? base.promptStyle : current.promptStyle ?? base.promptStyle,
    calibration: {
      ...(base.calibration ?? {}),
      ...(current.calibration ?? {}),
      /* Profile upgrades retain personal response tuning except for defaults whose old values
         caused broken camera behavior or imposed an unintended drive-speed ceiling. */
      ...(requiresBehaviorUpgrade
        ? {
            cameraMode: base.calibration?.cameraMode,
            baseSpeed: base.calibration?.baseSpeed,
          }
        : {}),
    },
    bindings: {
      /* Version four intentionally replaces the old arbitrary default layout as one coherent
         migration. Bindings are controller-local preferences, and the project does not retain
         backwards compatibility with obsolete layouts; calibration and hardware metadata remain. */
      ...(requiresBehaviorUpgrade
        ? cloneProfile(base.bindings ?? {})
        : { ...(base.bindings ?? {}), ...(current.bindings ?? {}) }),
    },
  };
}

export function pickActivePad(pads, activeInstanceKey) {
  if (!pads || pads.length === 0) return null;
  if (activeInstanceKey) {
    const match = pads.find((pad) => pad.instanceKey === activeInstanceKey);
    if (match) return match;
  }
  return pads[0];
}
