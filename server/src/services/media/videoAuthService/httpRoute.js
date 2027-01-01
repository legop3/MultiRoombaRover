// Video Auth HTTP Route
// Purpose: Wires the MediaMTX auth endpoint to session validation, audit logging, and policy checks.
// Scope: Handles request transport and token/session lookup while delegating stream parsing and auth decisions.
function registerVideoAuthRoute(deps) {
  const {
    app,
    io,
    logger,
    videoSessions,
    getRequestIp,
    logAdminEvent,
    extractStreamInfoFromBody,
    canAccessStream,
    trackRoomAudioSession,
    trackNetworkReader,
    trackMicSession,
  } = deps;

  app.post('/mediamtx/auth', (req, res) => {
    const body = req.body || {};
    const path = (body.path || '').replace(/^\//, '');
    const sessionId = body.user;
    const action = (body.action || '').toLowerCase();
    const protocol = (body.protocol || '').toLowerCase();
    const ip = getRequestIp(req, body.ip);
    const streamInfo = extractStreamInfoFromBody(body);

    logger.info('video auth request', { path: body.path, sessionId, stream: streamInfo, action, protocol });
    if (ip) {
      logAdminEvent({
        label: 'mediamtx',
        message: 'Media auth request',
        ip,
        meta: { path: body.path, sessionId, stream: streamInfo, action, protocol },
      });
    }

    const isRtspProtocol = protocol === 'rtsp' || protocol.startsWith('rtsp');
    const isLoopback = ip === '127.0.0.1' || ip === '::1';
    const isRoverAudioRead = action === 'read'
      && isRtspProtocol
      && streamInfo?.type === 'rover'
      && streamInfo.speaker;
    // Replay and snapshot workers read MediaMTX through loopback RTSP. They do
    // not represent a browser session. Rovers likewise read their dedicated
    // speaker feed without browser credentials; every other non-loopback
    // RTSP read remains subject to normal session authorization below.
    if ((action === 'read' && isRtspProtocol && isLoopback) || isRoverAudioRead) {
      return res.status(200).end();
    }
    /*
      Rover and server publishers reach MediaMTX only on the local network and intentionally
      do not carry browser session credentials. MediaMTX still invokes its global HTTP auth
      callback for RTSP, so explicitly admit that publish protocol while leaving WHEP reads
      under the existing session and role checks below.
    */
    if (streamInfo?.speaker && action === 'publish' && (!isRtspProtocol || !isLoopback)) return res.status(401).end();
    if (streamInfo?.speakerIngest && (action !== 'publish' || isRtspProtocol)) return res.status(401).end();
    if (action === 'publish' && isRtspProtocol && (streamInfo?.type !== 'roomAudio' || isLoopback)) {
      return res.status(200).end();
    }

    if (!sessionId || !streamInfo?.id) {
      logger.warn('auth missing session or stream (session=%s path=%s)', sessionId, path);
      return res.status(401).end();
    }

    const info = videoSessions.getSession(sessionId);
    const streamTypeMatches =
      info &&
      (info.sourceType === streamInfo.type
        || (info.sourceType === 'roomMic' && streamInfo.type === 'roomAudio')
        || (info.sourceType === 'roverMic' && streamInfo.speakerIngest));
    if (!info || !streamTypeMatches || info.sourceId !== streamInfo.id) {
      logger.warn('invalid session %s for stream %s:%s', sessionId, streamInfo.type, streamInfo.id);
      return res.status(401).end();
    }

    const socket = io.sockets.sockets.get(info.socketId);
    if (!socket) {
      videoSessions.revokeSession(sessionId);
      return res.status(401).end();
    }

    if (!canAccessStream({ socket, streamInfo, action, sourceType: info.sourceType })) {
      return res.status(401).end();
    }

    if (protocol === 'webrtc' && action === 'read') trackNetworkReader?.(body.id, socket, streamInfo, info, new URLSearchParams(body.query).get('networkReader'));
    if (streamInfo.speakerIngest && action === 'publish') trackMicSession?.(sessionId, body.id);
    if (streamInfo.type === 'roomAudio' && protocol === 'webrtc') trackRoomAudioSession(body.id, sessionId);
    return res.status(200).end();
  });
}

module.exports = {
  registerVideoAuthRoute,
};
