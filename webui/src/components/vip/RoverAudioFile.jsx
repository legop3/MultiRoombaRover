import { useEffect, useState } from 'react';
import { useSessionActions, useSessionSelector } from '../../context/SessionContext.jsx';
import { useSocket } from '../../context/SocketContext.jsx';

import { fieldClass } from './constants.js';

const MAX_UPLOAD_BYTES = 128 * 1024 * 1024;

export default function RoverAudioFile({ roverId }) {
  const socket = useSocket();
  const { playRoverFile, stopRoverFile } = useSessionActions();
  const playing = useSessionSelector(state => state.session?.roverFiles?.[roverId]);
  const available = useSessionSelector(state =>
    state.session?.roster?.some(rover => rover.id === roverId && rover.media?.audioPlayback?.enabled));
  const [file, setFile] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    function onError(event) {
      if (event.roverId === roverId) setError(event.reason);
    }
    socket?.on('roverFile:error', onError);
    return () => socket?.off('roverFile:error', onError);
  }, [socket, roverId]);

  async function run(action) {
    setPending(true);
    setError('');
    try { await action(); }
    catch (failure) { setError(failure.message); }
    finally { setPending(false); }
  }

  function play() {
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('Choose a file up to 128 MiB.');
      return;
    }
    void run(async () => playRoverFile({
      roverId, name: file.name, mime: file.type, audio: await file.arrayBuffer(),
    }));
  }

  return (
    <section aria-label="Audio file player" className="space-y-1 border-b border-white/20 p-1 text-sm text-white">
      <h3 className="font-semibold">Audio file</h3>
      <label className="grid min-w-0 gap-0.5 text-xs">
        <span>FLAC, MP3, WAV, or Ogg · up to 128 MiB</span>
        <input aria-label="Audio file" className={`${fieldClass} min-w-0`} type="file" accept=".flac,.mp3,.wav,.ogg,audio/flac,audio/x-flac,audio/mpeg,audio/wav,audio/ogg"
          disabled={!available || pending} onChange={event => setFile(event.target.files?.[0] ?? null)} />
      </label>
      <div className="flex flex-wrap gap-0.5">
        <button type="button" className="button-dark" disabled={!available || !file || pending} onClick={play}>Play</button>
        <button type="button" className="button-danger" disabled={!playing || pending}
          onClick={() => void run(() => stopRoverFile(roverId))}>Stop</button>
      </div>
      {playing && <p role="status" className="break-all text-xs text-slate-400">{playing.analyzing ? 'Analyzing' : 'Playing'} {playing.name}</p>}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </section>
  );
}
