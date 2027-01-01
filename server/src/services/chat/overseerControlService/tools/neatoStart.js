const { siteModeBlock } = require('./siteModeBlock');

module.exports = {
  id: 'neato_start',
  signature: 'neato_start()',
  description: 'Start Neato cleaning cycle.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  availability(ctx = {}) {
    const modeBlock = siteModeBlock(ctx);
    if (modeBlock) return modeBlock;
    if (!ctx.neatoState?.connected) return { available: false, reason: 'unavailable' };
    return { available: true, reason: null };
  },
  async execute({ neatoService }) {
    await neatoService.startCleaning();
    return { ok: true };
  },
};
