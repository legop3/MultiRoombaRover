// SSTV Audio Listener
// Purpose: Feeds a media element's live stream to the SSTV decoder without affecting playback.
import decoderUrl from './decoder.worklet.js?url&no-inline';

let shared = null;

// Browsers limit audio contexts, so every rover on the page shares one.
function getContext() {
  if (shared) return shared;
  const context = new AudioContext({ latencyHint: 'playback' });
  // Browsers keep audio processing suspended until the user interacts.
  const resume = () => {
    if (context.state !== 'running') context.resume().catch(() => {});
  };
  window.addEventListener('pointerdown', resume);
  window.addEventListener('keydown', resume);
  shared = { context, ready: context.audioWorklet.addModule(decoderUrl) };
  shared.ready.catch((error) => console.warn('SSTV decoder unavailable', error));
  return shared;
}

export function listenForSstv(element, onMessage) {
  // Audio worklets only exist on HTTPS pages and localhost.
  if (!window.AudioContext || !window.isSecureContext || !window.AudioWorkletNode) return () => {};
  let stopped = false;
  let stream = null;
  let source = null;
  let node = null;
  const { context, ready } = getContext();

  function disconnect() {
    source?.disconnect();
    node?.port.postMessage('stop');
    node?.disconnect();
    source = null;
    node = null;
  }

  async function connect() {
    try { await ready; } catch { return; }
    const next = element.srcObject;
    if (stopped || !next || next === stream || !next.getAudioTracks().length) return;
    disconnect();
    stream = next;
    source = context.createMediaStreamSource(next);
    node = new AudioWorkletNode(context, 'sstv-decoder');
    node.port.onmessage = ({ data }) => { if (!stopped) onMessage(data); };
    // The decoder outputs silence. Without a destination, browsers may not run it.
    source.connect(node).connect(context.destination);
  }

  // Reconnecting playback assigns a new stream to the same element.
  element.addEventListener('loadedmetadata', connect);
  void connect();
  return () => {
    stopped = true;
    element.removeEventListener('loadedmetadata', connect);
    disconnect();
  };
}
