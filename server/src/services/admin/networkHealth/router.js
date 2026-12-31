const snmp = require('net-snmp');

const interfaceTable = '1.3.6.1.2.1.31.1.1.1';
const transmitCounters = interfaceTable + '.10';

function openSession({ host, community, port }) {
  return snmp.createSession(host, community, { version: snmp.Version2c, port, retries: 0, timeout: 2000 });
}

function readColumn(session, oid) {
  return new Promise((resolve, reject) => {
    const rows = new Map();
    session.subtree(oid, 16, batch => {
      for (const row of batch) {
        if (!snmp.isVarbindError(row)) rows.set(Number(row.oid.slice(oid.length + 1)), row);
      }
      return rows.size >= 1024;
    }, error => error ? reject(error) : resolve(rows));
  });
}

// Counter discontinuity and agent uptime protect the delta across interface and router resets.
module.exports = function createRouter(config) {
  let previous;
  const session = config.host && config.community && openSession(config);
  const oids = [transmitCounters + '.' + config.interfaceIndex, '1.3.6.1.2.1.1.3.0', interfaceTable + '.19.' + config.interfaceIndex];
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

module.exports.discoverInterfaces = async function discoverInterfaces(config) {
  const session = openSession(config);
  const target = config.host + ':' + config.port;
  let replied = false;
  // Bound the entire walk even when a slow agent keeps replying to individual requests.
  let expired = false;
  const deadline = setTimeout(() => { expired = true; session.close(); }, 10000);
  try {
    const names = await readColumn(session, interfaceTable + '.1');
    replied = true;
    const counters = await readColumn(session, transmitCounters);
    const interfaces = [];
    for (const [index, row] of counters) {
      if (row.type !== snmp.ObjectType.Counter64) continue;
      const name = names.get(index)?.value?.toString() || 'Interface ' + index;
      interfaces.push({ index, name });
    }
    return { target, interfaces };
  } catch (error) {
    if (expired) throw new Error('Interface discovery at ' + target + ' exceeded 10 seconds.');
    if (error instanceof snmp.RequestTimedOutError) {
      throw new Error(replied ? 'Router replied, but reading upload counters timed out at ' + target
        : 'No SNMP reply from ' + target + '. Check the community, allowed source IP, and UDP firewall rule.');
    }
    throw new Error('SNMP discovery at ' + target + ' failed: ' + error.message);
  } finally {
    clearTimeout(deadline);
    if (!expired) session.close();
  }
};
