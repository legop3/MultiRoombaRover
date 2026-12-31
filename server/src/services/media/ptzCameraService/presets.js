// Camera presets: tidies what ONVIF reports and validates what admins enter.
// The camera owns preset storage, so nothing is saved on the server.

function normalizePresetName(rawName, token) {
  /*
    ONVIF cameras are inconsistent about preset names. Some return a readable
    Name field, some return name, and some only return the token. The browser
    needs a stable label for every button, so fall back to the token only after
    exhausting the human-facing fields the camera may provide.
  */
  const name = String(rawName || '').trim();
  if (name) return name;
  const tokenLabel = String(token || '').trim();
  return tokenLabel ? `Preset ${tokenLabel}` : 'Unnamed preset';
}

function normalizeOnvifPreset(entry, fallbackToken = '') {
  /*
    The onvif package returns camera XML converted to plain objects, but exact
    key casing can vary by device and service response. Normalize once at the
    service boundary so UI and socket callers never depend on vendor-specific
    field names.
  */
  if (!entry || typeof entry !== 'object') return null;
  const token = String(entry.token || entry.$?.token || entry.presetToken || entry.PresetToken || fallbackToken || '').trim();
  if (!token) return null;
  return {
    token,
    name: normalizePresetName(entry.name || entry.Name, token),
  };
}

function normalizeOnvifPresets(raw) {
  /*
    getPresets can come back as an array directly, as { presets }, or as nested
    ONVIF response data depending on the library/device pairing. Keep this
    intentionally permissive because a missing preset list should degrade to an
    empty panel, not a broken PTZ session.
  */
  const candidates = Array.isArray(raw)
    ? raw.map((entry) => [null, entry])
    : Array.isArray(raw?.presets)
    ? raw.presets.map((entry) => [null, entry])
    : Array.isArray(raw?.Presets)
    ? raw.Presets.map((entry) => [null, entry])
    : Array.isArray(raw?.GetPresetsResponse?.Preset)
    ? raw.GetPresetsResponse.Preset.map((entry) => [null, entry])
    : Array.isArray(raw?.Preset)
    ? raw.Preset.map((entry) => [null, entry])
    : raw && typeof raw === 'object'
    ? Object.entries(raw)
    : [];
  return candidates
    .map(([fallbackToken, entry]) => normalizeOnvifPreset(entry, fallbackToken))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

function normalizePresetToken(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token) throw new Error('Preset token is required');
  if (/[<>&'"]/.test(token)) throw new Error('Preset token contains invalid characters');
  return token;
}

function escapeOnvifXmlText(value) {
  /*
    The installed onvif package writes option values directly into SOAP XML.
    Escape admin-entered preset names before handing them to the package so a
    normal label like "Door & window" remains valid XML instead of corrupting
    the SetPreset request body.
  */
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizePresetCreateName(rawName) {
  /*
    The ONVIF API stores the preset at the camera's current position. A clear
    name is the only context future users get in the UI, so require a small
    non-empty label instead of silently creating "undefined" camera presets.
  */
  const name = String(rawName || '').trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Preset name is required');
  if (name.length > 60) throw new Error('Preset name must be 60 characters or less');
  return name;
}

function createPresetControls({ camera, callOnvif, initialize, forceMotionStop }) {
  const { state, logger, emitChange } = camera;

  async function refreshPresets(reason = 'presets', { alreadyConnected = false } = {}) {
    /*
      The camera owns preset storage. Reading it back after every create/delete
      keeps this server stateless and avoids a local JSON store drifting away from
      what ONVIF will actually accept for gotoPreset.
    */
    if (!alreadyConnected) await initialize();
    try {
      const raw = await callOnvif('getPresets', { profileToken: state.profileToken });
      state.presets = normalizeOnvifPresets(raw);
      state.presetsError = null;
    } catch (err) {
      state.presets = [];
      state.presetsError = err.message || String(err);
      logger.warn('Failed to refresh PTZ presets', { error: state.presetsError });
    }
    emitChange(reason);
    return state.presets;
  }

  async function gotoPreset(payload = {}, authorize = () => {}) {
    await initialize();
    const presetToken = normalizePresetToken(payload.token || payload.presetToken);
    /*
      Stop any continuous move before jumping to a preset. Without this, a held
      key or touch control can keep sending pan/tilt velocity while the camera is
      trying to execute the absolute preset move, which makes the final position
      feel inconsistent. Await the serialized safety stop instead of issuing a
      raw concurrent ONVIF request that could itself race an older movement.
    */
    authorize();
    await forceMotionStop('preset').catch(() => {});
    authorize();
    await callOnvif('gotoPreset', {
      profileToken: state.profileToken,
      /*
        This onvif package names the goto option "preset" even though it writes
        that value into the ONVIF PresetToken XML element. Keep the local variable
        named presetToken because that is what the camera and UI are actually
        handling, but send the package's expected option name here.
      */
      preset: presetToken,
    });
    return { ok: true, presetToken };
  }

  async function createPreset(payload = {}, authorize = () => {}) {
    await initialize();
    const presetName = normalizePresetCreateName(payload.name || payload.presetName);
    const options = {
      profileToken: state.profileToken,
      presetName: escapeOnvifXmlText(presetName),
    };
    /*
      ONVIF setPreset updates an existing token when one is supplied and creates a
      new preset when it is omitted. Support both so the UI can start simple with
      "create current position" and later reuse the same server action for rename
      or overwrite workflows if needed.
    */
    const rawPresetToken = String(payload.token || payload.presetToken || '').trim();
    const presetToken = rawPresetToken ? normalizePresetToken(rawPresetToken) : '';
    if (presetToken) options.presetToken = presetToken;
    authorize();
    const result = await callOnvif('setPreset', options);
    const presets = await refreshPresets('preset-create');
    return {
      ok: true,
      presetToken: result?.presetToken || result?.PresetToken || presetToken || null,
      presets,
    };
  }

  async function removePreset(payload = {}, authorize = () => {}) {
    await initialize();
    const presetToken = normalizePresetToken(payload.token || payload.presetToken);
    authorize();
    await callOnvif('removePreset', {
      profileToken: state.profileToken,
      presetToken,
    });
    return {
      ok: true,
      presetToken,
      presets: await refreshPresets('preset-remove'),
    };
  }

  return {
    refreshPresets,
    listPresets: () => refreshPresets('presets-list'),
    gotoPreset,
    createPreset,
    removePreset,
  };
}

module.exports = { createPresetControls };
