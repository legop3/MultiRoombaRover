// Identity Events
// Purpose: Announces every identity or permission change to other services.
// Scope: The one emitter shared by the identity modules.
const EventEmitter = require('events');

module.exports = new EventEmitter();
