// Chat Rover Notifications
// Purpose: Sends rover typing tones, optional rover TTS, and access-mode system notices.
// Scope: Owns rover-side notification effects derived from chat activity.
const logger = require('../../../globals/logger').child('chatService');
const { getMode, MODES } = require('../../access/modeManager');
const roverManager = require('../../rovers/roverManager');
const { issueCommand } = require('../../rovers/commandService');
const { speakToRover } = require('../../rovers/roverSpeakerService');
const { getAdminReason } = require('../../notices/adminReasonService');
const ptzCameraService = require('../../media/ptzCameraService');
const {
  TYPING_NOTE_DURATION,
  ACCESS_NOTICE_COOLDOWN_MS,
  ACCESS_KEYWORD_RE,
  TYPING_START_NOTE,
  TYPING_SEND_NOTE,
} = require('./constants');
const { getLastAccessNoticeAt, setLastAccessNoticeAt } = require('./state');

function playTypingNote(roverId, note, socketId) {
  if (!roverId) return;
  try {
    issueCommand(roverId, {
      type: 'song',
      song: { notes: [{ note, duration: TYPING_NOTE_DURATION }] },
    });
    const log = typeof logger.debug === 'function' ? logger.debug.bind(logger) : logger.info.bind(logger);
    log('Typing tone sent', { roverId, note, socketId });
  } catch (err) {
    const log = typeof logger.debug === 'function' ? logger.debug.bind(logger) : logger.info.bind(logger);
    log('Typing tone failed', { roverId, note, socketId, error: err.message });
  }
}

function normalizeTtsOptions(raw = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const speak = raw.speak !== false;
  if (!speak) return null;
  return { speak, engine: raw.engine, options: raw.options || {}, interruptOwn: raw.interruptOwn !== false };
}

function buildAccessNoticeText(mode, reasonText) {
  const label = mode === MODES.LOCKDOWN ? 'lockdown' : 'admin';
  const reason = reasonText ? ` Reason: ${reasonText}` : '';
  return `Heads up: the server is in ${label} mode.${reason}`;
}

function shouldSendAccessNotice(message, mode) {
  if (!message?.text || message.bot) return false;
  if (mode !== MODES.ADMIN && mode !== MODES.LOCKDOWN) return false;
  if (!ACCESS_KEYWORD_RE.test(message.text)) return false;
  const now = Date.now();
  if (now - getLastAccessNoticeAt() < ACCESS_NOTICE_COOLDOWN_MS) return false;
  setLastAccessNoticeAt(now);
  return true;
}

function maybeSendAccessNotice(message, sendSystemMessage, socket) {
  const mode = getMode(socket);
  if (!shouldSendAccessNotice(message, mode)) return;
  const reason = getAdminReason()?.text || '';
  const notice = buildAccessNoticeText(mode, reason);
  sendSystemMessage(notice);
}

function maybeSpeak(socket, message, ttsOptions) {
  if (!ttsOptions || !message) return;
  if (message.operatingMode === 'ptz') {
    /*
      PTZ has no rover websocket, but it does have a real speaker behind the
      Reolink/neolink path. Keep PTZ routing here so chat remains the single
      place that decides whether a user's message should produce speech, while
      ptzCameraService owns camera-specific permissions and playback details.
    */
    ptzCameraService.speakText(message.text, ttsOptions, socket)
      .then(() => {
        logger.info('PTZ TTS sent', { engine: ttsOptions.engine, socket: socket.id });
      })
      .catch((err) => {
        logger.warn('PTZ TTS send failed', { error: err.message, socket: socket.id });
      });
    return;
  }
  if (!message.roverId) return;
  const record = roverManager.rovers.get(message.roverId);
  const ttsEnabled = Boolean(record?.meta?.media?.audioPlayback?.enabled);
  if (!ttsEnabled) return;
  const { isQueuedDriver } = require('../../rovers/turnService');
  if (!roverManager.canDrive(message.roverId, socket) && !isQueuedDriver(message.roverId, socket?.id)) return;
  try {
    speakToRover(message.roverId, {
        text: message.text.replace(/\b(?:https?:\/\/|www\.)\S{25,}[^\s.,!?;:"'()\[\]{}]/g, ' [link] '),
        engine: ttsOptions.engine,
        options: ttsOptions.options || {},
    }, { socketId: socket.id, interruptOwn: ttsOptions.interruptOwn });
    logger.info('TTS sent', { roverId: message.roverId, engine: ttsOptions.engine, socket: socket.id });
  } catch (err) {
    logger.warn('TTS send failed', { roverId: message.roverId, error: err.message });
  }
}

module.exports = {
  playTypingNote,
  normalizeTtsOptions,
  maybeSendAccessNotice,
  maybeSpeak,
  TYPING_START_NOTE,
  TYPING_SEND_NOTE,
};
