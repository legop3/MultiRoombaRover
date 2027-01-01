const io = require('../../../globals/io');
const { setSourceGains } = require('./sourceMixer');
const { isAdmin } = require('../../access/roleService');
const { rovers } = require('../roverManager');
const { issueCommand, commandEvents } = require('../commandService');

const pending = new Map();
commandEvents.on('observation', ({ commandId, status, error }) => {
  if (status) pending.get(commandId)?.(status === 'ok' ? null : error || status);
});

function apply(roverId, speaker) {
  return new Promise(resolve => {
    let id;
    try { id = issueCommand(roverId, { type: 'speaker', speaker }); }
    catch (error) { resolve({ roverId, error: error.message }); return; }
    const timer = setTimeout(() => finish('Rover did not acknowledge the speaker command'), 5000);
    function finish(error) {
      clearTimeout(timer);
      pending.delete(id);
      resolve(error ? { roverId, error } : null);
    }
    pending.set(id, finish);
  });
}

function reported(record) {
  return record?.roverState?.speaker ?? record?.meta?.speaker;
}

io.on('connection', socket => {
  socket.on('speaker:sourceGains', (changes, reply = () => {}) => {
    try {
      if (!isAdmin(socket)) throw new Error('Not authorized');
      setSourceGains(changes);
      reply({ success: true });
    } catch (error) {
      reply({ error: error.message });
    }
  });

  socket.on('speaker:set', async (payload = {}, reply = () => {}) => {
    try {
      if (!isAdmin(socket)) throw new Error('Not authorized');
      const { roverId, volume, sync1, sync2 } = payload;
      const record = rovers.get(roverId);
      if (!record?.ws || !reported(record)) throw new Error('Rover speaker settings unavailable');
      if (volume !== undefined) {
        if (!Number.isInteger(volume) || volume < 0 || volume > 100 || sync1 !== undefined || sync2 !== undefined) {
          throw new Error('Expected a volume from 0 to 100');
        }
        const own = reported(record);
        const linked = own.sync1 && own.sync2 || [...rovers.values()].some(candidate => {
          const state = reported(candidate);
          return candidate.ws && state?.sync1 && state.sync2;
        });
        const send1 = own.sync1 || (own.sync2 && linked);
        const send2 = own.sync2 || (own.sync1 && linked);
        const targets = [...rovers].filter(([id, candidate]) => {
          const state = reported(candidate);
          return candidate.ws && (id === roverId || (send1 && state?.sync1) || (send2 && state?.sync2));
        });
        const failures = (await Promise.all(targets.map(([id]) => apply(id, { volume })))).filter(Boolean);
        if (failures.length) throw new Error(failures.map(({ roverId: id, error }) => `${id}: ${error}`).join(', '));
      } else {
        const flags = {};
        for (const [key, value] of Object.entries({ sync1, sync2 })) {
          if (value === undefined) continue;
          if (typeof value !== 'boolean') throw new Error('Expected boolean sync flags');
          flags[key] = value;
        }
        if (!Object.keys(flags).length) throw new Error('No speaker settings supplied');
        const failure = await apply(roverId, flags);
        if (failure) throw new Error(failure.error);
      }
      reply({ success: true });
    } catch (error) {
      reply({ error: error.message });
    }
  });
});
