const { siteModeBlock } = require('./siteModeBlock');

module.exports = {
  id: 'neato_clear_errors',
  signature: 'neato_clear_errors()',
  description: 'Clear Neato errors.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  availability(ctx = {}) {
    const modeBlock = siteModeBlock(ctx);
    if (modeBlock) return modeBlock;
    if (!ctx.neatoState?.connected) return { available: false, reason: 'unavailable' };
    return { available: true, reason: null };
  },
  async execute({ neatoService }) {
    await neatoService.clearErrors();
    return { ok: true };
  },
};
