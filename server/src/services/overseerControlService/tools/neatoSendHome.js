const { siteModeBlock } = require('./siteModeBlock');

module.exports = {
  id: 'neato_send_home',
  signature: 'neato_send_home()',
  description: 'Send Neato back to base.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  availability(ctx = {}) {
    const modeBlock = siteModeBlock(ctx);
    if (modeBlock) return modeBlock;
    if (!ctx.neatoState?.connected) return { available: false, reason: 'unavailable' };
    return { available: true, reason: null };
  },
  async execute({ neatoService }) {
    await neatoService.sendHome();
    return { ok: true };
  },
};
