import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useControlSelector } from '../../../controls/index.js';
import { useSettingsNamespace } from '../../../settings/index.js';
import { useSessionActions, useSessionSelector } from '../../../context/SessionContext.jsx';
import useServerUrl from '../../../hooks/useServerUrl.js';
import MediaMTXWebRTCPublisher from '../../../../.cache/mediamtx/publisher.js';
import { showMicConnectionNotice } from './connectionNotice.js';
import { waitForOutboundAudioFlow } from './whipTransport.js';
import { useControlHintLabel } from '../../ControlHint/useControlHintLabel.js';
import KeyPill from '../../KeyPill.jsx';
import CardFrame from '../../CardFrame/index.jsx';
import ExpansionToggle from '../../HudOverlays/newgen/CornerPods/ExpansionToggle.jsx';
import { FaMicrophone } from 'react-icons/fa';

export default function RoverMic({ roverId, warmOnMount = false, allowOpenMic = true }) {
  const { startRoverMic, readyRoverMic, stopRoverMic } = useSessionActions();
  const available = useSessionSelector(state => state.connected &&
    state.session?.roster?.some(rover => rover.id === roverId && rover.media?.audioPlayback?.enabled));
  const connected = useSessionSelector(state => state.session?.roverMics?.[roverId] === 'connected');
  const binding = useControlHintLabel('micPtt');
  const ptt = useControlSelector(control => Boolean(control.state.mic?.pttActive || control.state.mic?.touchRoverId === roverId));
  const { value, save } = useSettingsNamespace('roverMic', { openMicEnabled: false });
  const open = allowOpenMic && Boolean(value?.openMicEnabled);
  const micRequest = useControlSelector(control => control.state.mic?.micRequest ?? 0);
  const [localRequest, setLocalRequest] = useState(0);
  const lastRequest = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [held, setHeld] = useState(false);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const attempt = useRef(null);
  const talking = useRef(false);
  const serverUrl = useServerUrl();
  const wanted = available && (open || held || ptt);

  const stop = useCallback(() => {
    const current = attempt.current;
    attempt.current = null;
    if (!current) return;
    clearTimeout(current.deadline);
    current.stream?.getTracks().forEach(track => track.stop());
    current.publisher?.close();
    if (current.publisher?.sessionUrl) {
      fetch(current.publisher.sessionUrl, { method: 'DELETE', keepalive: true }).catch(() => {});
    }
    if (current.token) void stopRoverMic(roverId, current.token).catch(() => {});
  }, [roverId, stopRoverMic]);

  useLayoutEffect(() => {
    talking.current = wanted;
    if (attempt.current?.track) attempt.current.track.enabled = wanted;
  }, [wanted]);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    if (status === 'error') return showMicConnectionNotice(status, error);
  }, [status, error]);

  useEffect(() => {
    if (!available) {
      stop();
      setStatus('idle');
      return;
    }
    const request = `${micRequest}:${localRequest}`;
    const newPress = lastRequest.current === null ? warmOnMount : lastRequest.current !== request;
    lastRequest.current = request;
    if ((!wanted && !newPress) || attempt.current) return;

    const current = {};
    attempt.current = current;
    const isCurrent = () => attempt.current === current;
    const fail = failure => {
      if (!isCurrent()) return;
      stop();
      setStatus('error');
      setError(failure?.name === 'NotAllowedError' ? 'Microphone access was denied.'
        : failure?.name === 'NotFoundError' ? 'No microphone was found.'
        : failure?.message || 'Could not start the rover mic.');
    };
    setStatus('permission');
    setError('');

    async function start() {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      if (!isCurrent()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      setStatus('connecting');
      current.deadline = setTimeout(() => fail(new Error('The mic connection timed out.')), 15000);
      current.stream = stream;
      current.track = stream.getAudioTracks()[0];
      current.track.enabled = talking.current;
      const { token, whipUrl } = await startRoverMic(roverId);
      if (!isCurrent()) {
        void stopRoverMic(roverId, token).catch(() => {});
        return;
      }
      current.token = token;
      current.publisher = new MediaMTXWebRTCPublisher({
        url: serverUrl(whipUrl), user: token, pass: token, stream,
        audioCodec: 'opus', audioBitrate: 64, audioVoice: true,
        onConnected: async () => {
          const peer = current.publisher?.pc;
          try {
            await waitForOutboundAudioFlow(peer);
            if (!isCurrent() || current.publisher.pc !== peer) return;
            await readyRoverMic(roverId, token);
            if (isCurrent()) {
              clearTimeout(current.deadline);
              current.deadline = null;
              current.wasReady = true;
              setError('');
              setStatus('ready');
            }
          } catch (failure) {
            if (current.publisher?.pc === peer) fail(failure);
          }
        },
        onError: () => {
          if (isCurrent()) {
            if (current.wasReady) {
              setStatus('reconnecting');
              current.deadline ??= setTimeout(() => fail(new Error('The mic could not reconnect.')), 15000);
            }
          }
        },
      });
    }
    void start().catch(fail);
  }, [available, localRequest, micRequest, readyRoverMic, roverId, serverUrl, startRoverMic, stop, stopRoverMic, wanted, warmOnMount]);

  useEffect(() => {
    if (status !== 'ready' || connected) return;
    stop();
    setError('The rover closed the mic session.');
    setStatus('error');
  }, [connected, status, stop]);

  return (
    <div className="pointer-events-auto relative border-b border-white/20 text-white">
      <div className="flex flex-wrap items-center gap-0.5">
        <button type="button" aria-label="Hold to talk" aria-pressed={wanted} title={connected && wanted ? 'Mic live' : 'Hold to talk'} className={`inline-flex h-8 touch-none items-center gap-1 px-1 ${connected && wanted ? 'text-emerald-400' : wanted ? 'text-amber-300' : ''}`} disabled={!available}
          onPointerDown={event => {
            event.currentTarget.setPointerCapture(event.pointerId);
            setLocalRequest(value => value + 1);
            setHeld(true);
          }}
          onLostPointerCapture={() => setHeld(false)}
          onPointerUp={() => setHeld(false)}
          onPointerCancel={() => setHeld(false)}
          onKeyDown={event => {
            if (event.key === ' ' || event.key === 'Enter') {
              if (!event.repeat) setLocalRequest(value => value + 1);
              setHeld(true);
            }
          }}
          onKeyUp={() => setHeld(false)} onBlur={() => setHeld(false)}>
          <FaMicrophone /> <KeyPill label={binding} />
        </button>
        <ExpansionToggle direction={expanded ? 'right' : 'left'} label={expanded ? 'Close mic options' : 'Open mic options'}
          onClick={() => setExpanded(!expanded)} className="order-first h-8! w-3!" />
        {expanded && <div className="absolute right-full bottom-0 w-40 max-w-[70vw] rounded-l-lg bg-black/60 p-1">
          <CardFrame title="Microphone" bodyClassName="p-1">
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={open} disabled={!available || !allowOpenMic}
                onChange={event => save({ openMicEnabled: event.target.checked })} /> Open mic
            </label>
          </CardFrame>
        </div>}
      </div>
    </div>
  );
}
