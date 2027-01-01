// Room Light Disco
// Purpose: Changes every colour light to a new random colour each second for five minutes.
const { runtime } = require('./state');
const { createBrightRandomRgbColor } = require('./lightColors');
const { splitResults } = require('./bulkResults');

const DISCO_INTERVAL_MS = 1000;
const DISCO_DURATION_MS = 5 * 60 * 1000;

function createDisco({
  logger,
  assertReady,
  getColorLightIds,
  getControllableEntityIds,
  setEntityState,
  turnOnLightAtFullBrightness,
}) {
  // Active disco run, or null: { timer, endsAt, offAtEnd, pending }.
  let disco = null;

  function stopDisco() {
    if (!disco) return;
    clearInterval(disco.timer);
    disco = null;
    logger.info('Disco stopped');
  }

  function runDiscoStep(run) {
    if (Date.now() >= run.endsAt) {
      stopDisco();
      if (run.offAtEnd) {
        getColorLightIds().forEach((id) => {
          setEntityState(id, 'off', { source: 'disco:end' }).catch((err) => {
            logger.warn('Failed to turn off light after disco', { entityId: id, error: err.message });
          });
        });
      }
      return;
    }
    if (!runtime.connection) return;

    getColorLightIds().forEach((id) => {
      if (run.pending.has(id)) return;
      run.pending.add(id);
      turnOnLightAtFullBrightness(id, { rgb_color: createBrightRandomRgbColor() })
        .catch((err) => {
          logger.warn('Disco color change failed', { entityId: id, error: err.message });
        })
        .finally(() => run.pending.delete(id));
    });
  }

  // A bulk on/off request during a disco decides what the lights do once it ends.
  function setDiscoEnding(state) {
    if (disco) disco.offAtEnd = state !== 'on';
  }

  async function startDisco(options = {}) {
    assertReady();
    const colorIds = getColorLightIds();
    if (!colorIds.length) throw new Error('No RGB lights available');

    stopDisco();
    const run = { timer: null, endsAt: Date.now() + DISCO_DURATION_MS, offAtEnd: false, pending: new Set() };
    disco = run;
    run.timer = setInterval(() => runDiscoStep(run), DISCO_INTERVAL_MS);
    runDiscoStep(run);

    const source = String(options?.source || 'homeAssistant:startDisco');
    logger.info('Disco started', { source, colorLights: colorIds.length });
    const otherIds = getControllableEntityIds().filter((id) => !colorIds.includes(id));
    const results = await Promise.allSettled(
      otherIds.map((id) => setEntityState(id, 'off', { source: `${source}:non-rgb-off` })),
    );
    const { failures } = splitResults(results, otherIds);
    if (failures.length) logger.warn('Some non-RGB lights failed to turn off for disco', { failures });
    return { colorLights: colorIds.length, durationMs: DISCO_DURATION_MS, failures };
  }

  return { startDisco, stopDisco, setDiscoEnding };
}

module.exports = { createDisco };
