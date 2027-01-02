// Replay Preview
// Purpose: A tiny rolling film strip of what a replay would contain if it were requested now.
import RoverLabel from '../../rovers/RoverLabel.jsx';
import { useSharedClock } from '../../../hooks/useSharedClock.js';
import useReplayPreview from './useReplayPreview.js';

const MAX_ROWS = 3;

function PreviewRow({ source, showLabel, frames, durationMs, now }) {
  return (
    <div className="relative h-7 overflow-hidden rounded-sm bg-black">
      {frames.map((frame) => (
        <img
          key={frame.id}
          src={frame.image}
          alt=""
          // A picture's right edge marks its moment. The strip is six pictures
          // wide, so at -600% that edge leaves the strip exactly when the
          // moment leaves the replay.
          className="absolute inset-y-0 right-0 h-full w-1/6 object-cover transition-transform duration-1000 ease-linear"
          style={{ transform: `translateX(${Math.min(0, ((frame.at - now) / durationMs) * 600)}%)` }}
        />
      ))}
      {showLabel ? (
        <span className={`absolute top-0 left-0 flex max-w-1/2 rounded-br-sm bg-black/70 text-[0.6rem] leading-tight ${source.type === 'rover' ? '' : 'px-0.5'}`}>
          {source.type === 'rover'
            ? <RoverLabel name={source.label} colors={source.colors} fallback={source.id} className="min-w-0 truncate" />
            : <span className="truncate">{source.label}</span>}
        </span>
      ) : null}
      {!frames.length ? <span className="absolute inset-0 flex items-center justify-center text-[0.65rem] text-slate-400">No preview</span> : null}
    </div>
  );
}

export default function ReplayPreview({ sources, durationMs }) {
  const rows = sources.slice(0, MAX_ROWS);
  const now = useSharedClock(1000, rows.length > 0);
  const frames = useReplayPreview(rows.map((source) => source.key), durationMs);
  if (!rows.length || !durationMs) return null;

  return (
    <div className="surface space-y-0.5" title="If you can see a moment here, it will be in the replay.">
      {rows.map((source) => (
        <PreviewRow
          key={source.key}
          source={source}
          showLabel={sources.length > 1}
          frames={frames.filter((frame) => frame.key === source.key)}
          durationMs={durationMs}
          now={now}
        />
      ))}
      <div className="flex justify-between text-[0.65rem] leading-none text-slate-400">
        <span>{Math.round(durationMs / 1000)}s ago</span>
        {sources.length > MAX_ROWS ? <span>+{sources.length - MAX_ROWS} more</span> : null}
        <span>Now</span>
      </div>
    </div>
  );
}
