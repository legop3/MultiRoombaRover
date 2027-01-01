import { useRef, useState } from 'react';
import CardFrame from '../../../ui/CardFrame.jsx';

function SourceGainSlider({ channel, saveGains }) {
  const { id, label, gainDb, muted } = channel;
  const [draft, setDraft] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const uncommitted = useRef(null);
  const value = draft ?? gainDb;

  function commit() {
    const next = uncommitted.current;
    if (next === null) return;
    // Consume the edit before awaiting so release and blur cannot both save it.
    uncommitted.current = null;
    if (next === gainDb) {
      setDraft(null);
      return;
    }

    void save({ gainDb: next });
  }

  async function save(patch) {
    setPending(true);
    setError('');
    try {
      await saveGains({ [id]: patch });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setDraft(null);
      setPending(false);
    }
  }

  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-0.5 py-0.5">
      <label className="grid gap-0.5 text-xs text-slate-200">
        <span className="flex justify-between">
          <span>{label}</span>
          <span>{`${value > 0 ? '+' : ''}${value.toFixed(1)} dB`}</span>
        </span>
        <input type="range" min="-12" max="12" step="0.1" value={value} disabled={pending}
          className="w-full"
          onChange={event => {
            const next = Number(event.target.value);
            uncommitted.current = next;
            setDraft(next);
            setError('');
          }}
          onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </label>
      <label className="inline-flex items-center gap-0.5 text-xs">
        <input type="checkbox" checked={muted} disabled={pending}
          aria-label={`Mute ${label}`}
          onChange={event => void save({ muted: event.target.checked })} />
        Mute
      </label>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

export default function SourceMixer({ channels, saveGains }) {
  return (
    <CardFrame title="Global source mixer" bodyClassName="px-0.5">
      {!channels.length && <p className="text-xs">No source channels available.</p>}
      {channels.map(channel => (
        <SourceGainSlider key={channel.id} channel={channel} saveGains={saveGains} />
      ))}
    </CardFrame>
  );
}
