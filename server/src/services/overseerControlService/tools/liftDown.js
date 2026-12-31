const { siteModeBlock } = require('./siteModeBlock');

module.exports = {
  id: 'lift_down',
  signature: 'lift_down()',
  description: 'Move the lift downward.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  availability(ctx = {}) {
    const modeBlock = siteModeBlock(ctx);
    if (modeBlock) return modeBlock;
    if (!ctx.liftState?.connected) return { available: false, reason: 'unavailable' };
    if (ctx.liftState?.busy) return { available: false, reason: 'busy' };
    return { available: true, reason: null };
  },
  async execute({ liftService, actor = 'overseerControl' }) {
    const resp = await liftService.moveDown(actor);
    return { ok: true, resp };
  },
};
