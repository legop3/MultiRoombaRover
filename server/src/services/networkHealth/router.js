const snmp = require('net-snmp');

// Counter discontinuity and agent uptime protect the delta across interface and router resets.
module.exports = function createRouter(config) {
  let previous;
  const session = config.host && config.community && snmp.createSession(config.host, config.community, {
    version: snmp.Version2c, port: config.port, retries: 0, timeout: 2000,
  });
  const base = '1.3.6.1.2.1.31.1.1.1';
  const oids = [base + '.10.' + config.interfaceIndex, '1.3.6.1.2.1.1.3.0', base + '.19.' + config.interfaceIndex];
  return {
    close() { if (session) session.close(); },
    async sample() {
      if (!session) return { mbps: null, error: 'Set router address and read-only community.' };
      try {
        const rows = await new Promise((resolve, reject) => session.get(oids, (error, values) => error ? reject(error) : resolve(values)));
        if (snmp.isVarbindError(rows[0]) || rows[0].type !== snmp.ObjectType.Counter64) throw Error('WAN transmit counter unavailable. Check interface index.');
        const bytes = BigInt('0x' + rows[0].value.toString('hex'));
        const now = performance.now();
        const uptime = rows[1].value;
        const epoch = rows[2].value;
        const valid = previous && now - previous.now < 15000 && uptime >= previous.uptime && epoch === previous.epoch && bytes >= previous.bytes;
        const mbps = valid ? Number(bytes - previous.bytes) * 0.008 / (now - previous.now) : null;
        previous = { now, bytes, uptime, epoch };
        return { mbps, error: null };
      } catch (error) {
        previous = null;
        return { mbps: null, error: error.message };
      }
    },
  };
};
