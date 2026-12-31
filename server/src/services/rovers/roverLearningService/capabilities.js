// Match actuator configuration, not a rover's display name or changing telemetry.

function controlProfile(meta = {}) {
  return Object.fromEntries(['cameraServo', 'headlight', 'roomba', 'platform']
    .map((key) => [key, meta?.[key] ?? null]));
}

module.exports = { controlProfile };
