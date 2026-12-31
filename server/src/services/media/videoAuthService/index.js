// Video Auth Service Module
// Purpose: Composes MediaMTX stream parsing, authorization policy, and HTTP route registration.
// Scope: Exposes the video-auth service boundary while keeping runtime behavior unchanged.
const { app } = require('../../../globals/http');
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('videoAuth');
const roomAudioService = require('../roomAudioService');
const videoSessions = require('../videoSessions');
const { passesMode } = require('../../access/modeManager');
const { isAdmin, getRole } = require('../../access/roleService');
const turnService = require('../../rovers/turnService');
const roverManager = require('../../rovers/roverManager');
const ptzCameraService = require('../ptzCameraService');
const { getRequestIp, getSocketIp, isLocalNetwork } = require('../../../helpers/ipResolver');
const { logAdminEvent } = require('../../admin/adminLogService');

const { extractStreamInfoFromBody } = require('./streamParsing');
const { createVideoAuthPolicy } = require('./policy');
const { registerVideoAuthRoute } = require('./httpRoute');

const { canAccessStream } = createVideoAuthPolicy({
  passesMode,
  isAdmin,
  getRole,
  turnService,
  roverManager,
  ptzCameraService,
  roomAudioService,
  getSocketIp,
  isLocalNetwork,
});

registerVideoAuthRoute({
  app,
  io,
  logger,
  videoSessions,
  getRequestIp,
  logAdminEvent,
  extractStreamInfoFromBody,
  canAccessStream,
  trackNetworkReader: require('../../admin/networkHealth/mediaReaders').track,
  trackRoomAudioSession: roomAudioService.trackMediaSession,
  trackMicSession: (token, id) => require('../../rovers/roverSpeakerService/sources/mic').trackMicSession(token, id),
});

module.exports = {};
