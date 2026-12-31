// Saved Notice
// Purpose: Shared behaviour for the short admin-written texts the server remembers across restarts.
// Scope: Each notice owns one JSON file, one bus event, and one admin-only socket event.
const fs = require('fs');
const io = require('../../../globals/io');
const { isAdmin } = require('../../access/roleService');
const { publishEvent } = require('../../core/eventBus');
const { resolveDataPath } = require('../../../helpers/dataPaths');
const { writeJsonFile } = require('../../../helpers/jsonFile');
const { actorFor } = require('../../../helpers/socketActor');

const MAX_LENGTH = 240;

function normalizeNotice(input) {
  return typeof input === 'string' ? input.replace(/\s+/g, ' ').trim() : '';
}

function createSavedNotice({ name, label, fileName, replyKey, logger }) {
  const storePath = resolveDataPath(fileName);
  let cache = null;

  function get() {
    if (cache) return cache;
    try {
      cache = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') logger.warn(`Failed to load ${name}`, err.message);
    }
    return cache;
  }

  function save(text, meta) {
    const payload = { text, updatedAt: Date.now(), updatedBy: meta.by || null };
    writeJsonFile(storePath, payload);
    cache = payload;
    publishEvent({ source: name, type: `${name}.updated`, payload });
    return payload;
  }

  function set(text, meta = {}) {
    const clean = normalizeNotice(text);
    if (!clean) throw new Error(`${label} text required`);
    if (clean.length > MAX_LENGTH) throw new Error(`${label} too long (max ${MAX_LENGTH} chars)`);
    return save(clean, meta);
  }

  function clear(meta = {}) {
    return save(null, meta);
  }

  io.on('connection', (socket) => {
    socket.on(`${name}:set`, ({ text } = {}, cb = () => {}) => {
      if (!isAdmin(socket)) return cb({ error: 'Not authorized' });
      try {
        const meta = { by: actorFor(socket) };
        const isEmpty = text == null || String(text).trim() === '';
        cb({ success: true, [replyKey]: isEmpty ? clear(meta) : set(text, meta) });
      } catch (err) {
        cb({ error: err.message });
      }
    });
  });

  return { get, set, clear };
}

module.exports = { createSavedNotice };
