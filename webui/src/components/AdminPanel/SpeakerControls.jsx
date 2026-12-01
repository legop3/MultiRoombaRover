import { useState } from 'react';

export default function SpeakerControls({ rover, setSpeaker }) {
  const { volume, sync1, sync2 } = rover.speaker;
  const [draft, setDraft] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function apply(settings) {
    setPending(true);
    setError('');
    try {
      await setSpeaker(rover.id, settings);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setDraft(null);
      setPending(false);
    }
  }

  function commit() {
    if (draft !== null && !pending) {
      if (draft === volume) setDraft(null);
      else void apply({ volume: draft });
    }
  }

  return (
    <div className="flex w-full flex-wrap items-end gap-x-2 gap-y-0.5 text-xs text-slate-300">
      <label className="grid min-w-24 flex-1 gap-0.5">
        <span className="flex items-baseline justify-between gap-1"><span>Speaker volume</span><span className="tabular-nums">{draft ?? volume}%</span></span>
        <input type="range" min="0" max="100" value={draft ?? volume} disabled={pending}
          aria-label={`${rover.name || rover.id} speaker volume`} className="w-full"
          onChange={event => setDraft(Number(event.target.value))}
          onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </label>
      <div className="flex gap-2">
        <label className="inline-flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={sync1} disabled={pending}
          onChange={event => void apply({ sync1: event.target.checked })} /> Sync 1</label>
        <label className="inline-flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={sync2} disabled={pending}
          onChange={event => void apply({ sync2: event.target.checked })} /> Sync 2</label>
      </div>
      {error && <p role="alert" className="text-red-400">{error}</p>}
    </div>
  );
}
