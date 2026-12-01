import { useState } from 'react';
import { useSessionActions, useSessionSelector } from '../../context/SessionContext.jsx';
import CardFrame from '../CardFrame/index.jsx';

const MAX_UPLOAD_BYTES = 128 * 1024 * 1024;

export default function RoverAudioFile({ roverId }) {
  const { playRoverFile, stopRoverFile } = useSessionActions();
  const playing = useSessionSelector(state => state.session?.roverFiles?.[roverId]);
  const available = useSessionSelector(state =>
    state.session?.roster?.some(rover => rover.id === roverId && rover.media?.audioPlayback?.enabled));
  const [file, setFile] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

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
    <CardFrame title="Play an audio file" bodyClassName="space-y-2 p-2 text-sm">
      <label className="grid gap-1">
        <span>FLAC, MP3, WAV, or Ogg · up to 128 MiB</span>
        <input type="file" accept=".flac,.mp3,.wav,.ogg,audio/flac,audio/x-flac,audio/mpeg,audio/wav,audio/ogg"
          disabled={!available || pending} onChange={event => setFile(event.target.files?.[0] ?? null)} />
      </label>
      <div className="flex gap-2">
        <button type="button" className="button-dark" disabled={!available || !file || pending} onClick={play}>Play</button>
        <button type="button" className="button-dark" disabled={!playing || pending}
          onClick={() => void run(() => stopRoverFile(roverId))}>Stop</button>
      </div>
      {playing && <p role="status">Playing {playing.name}</p>}
      {error && <p role="alert" className="text-red-400">{error}</p>}
    </CardFrame>
  );
}
