import { useState } from 'react';

// Matches the server and roverd limits (100 kbit/s to 8 Mbit/s); the slider
// keeps to the useful range for a 640x480 rover stream.
const MIN_KBPS = 250;
const MAX_KBPS = 4000;
const STEP_KBPS = 250;

function formatKbps(kbps) {
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(2).replace(/\.?0+$/, '')} Mbit/s` : `${kbps} kbit/s`;
}

export default function VideoBitrateControls({ rover, setVideoBitrate }) {
  const current = Math.round(rover.video.bitrate / 1000);
  const [draft, setDraft] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function commit() {
    if (draft === null || pending) return;
    if (draft === current) {
      setDraft(null);
      return;
    }
    setPending(true);
    setError('');
    try {
      await setVideoBitrate(rover.id, draft * 1000);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setDraft(null);
      setPending(false);
    }
  }

  const shown = draft ?? Math.min(MAX_KBPS, Math.max(MIN_KBPS, current));
  return (
    <div className="flex w-full flex-wrap items-end gap-x-2 gap-y-0.5 text-xs text-slate-300">
      <label className="grid min-w-24 flex-1 gap-0.5">
        <span className="flex items-baseline justify-between gap-1">
          <span>Video bitrate</span>
          <span className="tabular-nums">{formatKbps(draft ?? current)}</span>
        </span>
        <input type="range" min={MIN_KBPS} max={MAX_KBPS} step={STEP_KBPS} value={shown} disabled={pending}
          aria-label={`${rover.name || rover.id} video bitrate`} className="w-full"
          onChange={event => setDraft(Number(event.target.value))}
          onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </label>
      {error && <p role="alert" className="text-red-400">{error}</p>}
    </div>
  );
}
