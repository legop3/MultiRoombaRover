// WHEP Player Helper
// Purpose: Implements browser playback utilities for WHEP/WebRTC media streams. Scope: Manages stream attach/detach, lifecycle cleanup, and error handling hooks.
/* global Buffer */

import { setVideoPeer } from './networkTelemetry.js';

const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'turn:your.turn.server:3478', username: 'user', credential: 'pass' },
  ],
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
};

function encodeBase64(value) {
  if (typeof btoa === 'function') {
    return btoa(value);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(value).toString('base64');
  }
  throw new Error('No base64 encoder available');
}

function buildAuthHeader(token) {
  if (!token) return {};
  const credential = `${token}:${token}`;
  const encoded = encodeBase64(credential);
  return { Authorization: `Basic ${encoded}` };
}

export class WhepPlayer {
  constructor({ url, token, video, onStatus, audioOnly = false, receiveAudio = true, startMuted = null }) {
    this.url = url;
    this.token = token;
    this.video = video;
    this.audioOnly = audioOnly;
    this.receiveAudio = receiveAudio;
    /*
      Browser autoplay usually requires normal video streams to start muted,
      while audio-only streams need to start audible. Keep that historical
      default, but allow a caller that is already behind a user gesture, such as
      the PTZ fullscreen controller, to request audible inline audio.
    */
    this.startMuted = startMuted === null ? !audioOnly : Boolean(startMuted);
    this.pc = null;
    this.abortController = null;
    this.onStatus = onStatus;
    this.onPageHide = () => this.releaseSession();
  }

  notify(status, detail) {
    if (typeof this.onStatus === 'function') {
      this.onStatus(status, detail);
    }
  }

  configureVideoElement() {
    if (!this.video) return;
    this.video.playsInline = true;
    this.video.autoplay = true;
    this.video.muted = this.startMuted;
    if (typeof this.video.disableRemotePlayback !== 'undefined') {
      this.video.disableRemotePlayback = true;
    }
    if ('latencyHint' in HTMLMediaElement.prototype) {
      this.video.latencyHint = 'interactive';
    }
  }

  async start() {
    if (!this.url || !this.video) {
      throw new Error('Media target missing');
    }
    this.stop();
    this.notify('connecting');
    this.configureVideoElement();
    this.abortController = new AbortController();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    setVideoPeer(this.video, pc);
    const stream = new MediaStream();
    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((mediaTrack) => stream.addTrack(mediaTrack));
      this.video.srcObject = stream;
      if (event.track?.kind === 'video' && 'playoutDelayHint' in event.receiver) {
        event.receiver.playoutDelayHint = 0;
      }
    };
    if (this.audioOnly) {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    } else {
      pc.addTransceiver('video', { direction: 'recvonly' });
      if (this.receiveAudio) {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }
    }

    pc.onconnectionstatechange = () => {
      this.notify(pc.connectionState);
    };
    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      if (state === 'failed' || state === 'disconnected') {
        this.notify(state);
      }
    };

    try {
      const offer = await pc.createOffer({
        offerToReceiveAudio: this.audioOnly ? true : this.receiveAudio,
        offerToReceiveVideo: !this.audioOnly,
      });
      await pc.setLocalDescription(offer);

      const response = await fetch(this.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          ...buildAuthHeader(this.token),
        },
        body: offer.sdp,
        signal: this.abortController.signal,
      });
      if (!response.ok) {
        /*
          MediaMTX includes the useful rejection reason in the response body
          for many 4xx WHEP failures, such as unsupported codecs or malformed
          SDP. Surface that body so camera/video debugging does not stop at a
          generic HTTP status code.
        */
        const body = await response.text().catch(() => '');
        const detail = body ? `: ${body.slice(0, 180)}` : '';
        throw new Error(`WHEP request failed: ${response.status}${detail}`);
      }
      const location = response.headers.get('Location');
      if (location) {
        const session = new URL(location, response.url);
        // Send the credential only to the signaling origin that issued it.
        if (session.origin === new URL(this.url, window.location.href).origin) {
          this.sessionUrl = session.href;
          window.addEventListener('pagehide', this.onPageHide);
          if (pc !== this.pc) { this.releaseSession(); return; }
        }
      }
      const answerSdp = await response.text();
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      pc.getReceivers().forEach((receiver) => {
        if ('playoutDelayHint' in receiver) {
          receiver.playoutDelayHint = 0;
        }
      });
      await this.video.play().catch(() => {});
      this.notify('playing');
    } catch (err) {
      this.notify('error', err.message);
      this.stop();
      throw err;
    }
  }

  releaseSession() {
    window.removeEventListener('pagehide', this.onPageHide);
    if (!this.sessionUrl) return;
    const url = this.sessionUrl;
    this.sessionUrl = null;
    void fetch(url, { method: 'DELETE', headers: buildAuthHeader(this.token), keepalive: true }).catch(() => {});
  }

  stop() {
    this.releaseSession();
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.pc) {
      this.pc.getSenders().forEach((sender) => sender.track?.stop());
      this.pc.getReceivers().forEach((receiver) => receiver.track?.stop());
      this.pc.close();
      this.pc = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
    this.notify('stopped');
  }
}
