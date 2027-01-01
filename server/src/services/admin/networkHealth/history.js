const Database = require('better-sqlite3');
const { resolveDataPath } = require('../../../helpers/dataPaths');
let db;

function open() {
  if (db) return db;
  db = new Database(resolveDataPath('network-health.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY, record TEXT NOT NULL, delivery TEXT)');
  // A process gap cannot establish when users recovered.
  db.prepare("UPDATE incidents SET record=json_set(record, '$.ended', json_extract(record,'$.updated'), '$.endReason','Monitoring interrupted') WHERE json_extract(record,'$.ended') IS NULL").run();
  return db;
}
function save(record) {
  open().prepare('INSERT INTO incidents (id, record) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET record=excluded.record').run(record.id, JSON.stringify(record));
  db.prepare('DELETE FROM incidents WHERE id < (SELECT id FROM incidents ORDER BY id DESC LIMIT 1 OFFSET 49)').run();
}
function recent() {
  return open().prepare("SELECT record FROM incidents WHERE json_extract(record, '$.scope')='wan' ORDER BY id DESC LIMIT 50").all().map(row => JSON.parse(row.record));
}
function pending() {
  if (!db) return [];
  return db.prepare("SELECT record,delivery FROM incidents WHERE json_extract(record,'$.scope')='wan' AND (delivery IS NULL OR json_extract(record,'$.updated') != json_extract(delivery,'$.updated') OR (json_extract(record,'$.ended') IS NOT NULL AND json_extract(delivery,'$.ended') IS NULL)) ORDER BY id").all();
}
function delivered(id, value) {
  db.prepare('UPDATE incidents SET delivery=? WHERE id=?').run(JSON.stringify(value), id);
}
module.exports = { save, recent, pending, delivered, open };
