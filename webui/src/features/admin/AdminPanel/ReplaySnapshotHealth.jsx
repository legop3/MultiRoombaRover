// Replay buffer and snapshot health for each source.
import CardFrame from '../../../ui/CardFrame.jsx';
import RoverLabel from '../../rovers/RoverLabel.jsx';

function formatGigabytes(bytes) {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

function ReplayArchiveHealth({ archive }) {
  if (!archive?.mounted) return null;
  const { space, error } = archive;
  return (
    <>
      <div className="flex items-center justify-between">
        <span>Replay drive</span>
        <span className={!space || space.low ? 'text-amber-300' : 'text-emerald-300'}>
          {space ? `${formatGigabytes(space.freeBytes)} of ${formatGigabytes(space.totalBytes)} free` : 'space unknown'}
        </span>
      </div>
      {error ? <p className="text-amber-300 wrap-anywhere">Last archive failed. {error}</p> : null}
    </>
  );
}

export default function ReplaySnapshotHealth({ health, roster = [] }) {
  if (!health) return <CardFrame title="Replay and snapshot health" bodyClassName="p-0.5 text-xs text-slate-400">Waiting for health data.</CardFrame>;
  const replay = health.replay || { sources: [], readyCount: 0, totalCount: 0 };
  const snapshots = health.snapshots || { rovers: [], rooms: [] };
  const roverColorsFor = (id) => roster.find((entry) => String(entry.id) === String(id))?.colors || null;
  const replaySummary = `${replay.readyCount}/${replay.totalCount} sources ready`;
  const roverStale = snapshots.rovers.filter((entry) => entry.stale).length;
  const roomStale = snapshots.rooms.filter((entry) => entry.stale).length;
  return (
    <CardFrame title="Replay and snapshot health" bodyClassName="space-y-0.5 p-0.5">
      <div className="surface space-y-0.5 text-xs text-slate-200">
        <div className="flex items-center justify-between">
          <span>Replay segments</span>
          <span className="text-slate-400">{replaySummary}</span>
        </div>
        <ReplayArchiveHealth archive={replay.archive} />
        <div className="flex items-center justify-between">
          <span>Rover snapshots</span>
          <span className={roverStale ? 'text-amber-300' : 'text-emerald-300'}>
            {snapshots.rovers.length - roverStale}/{snapshots.rovers.length} ok
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Room cameras</span>
          <span className={roomStale ? 'text-amber-300' : 'text-emerald-300'}>
            {snapshots.rooms.length - roomStale}/{snapshots.rooms.length} ok
          </span>
        </div>
      </div>
      <details className="text-xs text-slate-300"><summary className="cursor-pointer">Replay sources ({replay.sources.length})</summary>
        {replay.sources.map((source) => (
          <div key={`${source.type}:${source.id}`} className="flex items-center justify-between">
            {source.type === 'rover' ? (
              <RoverLabel name={source.label} colors={roverColorsFor(source.id)} fallback={source.id} />
            ) : (
              <span>{source.label}</span>
            )}
            <span className={source.ready ? 'text-emerald-300' : 'text-amber-300'}>
              {source.recentCount}/{source.neededCount}
            </span>
          </div>
        ))}
      </details>
      <details className="text-xs text-slate-300"><summary className="cursor-pointer">Rover snapshots ({snapshots.rovers.length})</summary>
        {snapshots.rovers.map((entry) => (
          <div key={`rover:${entry.id}`} className="flex items-center justify-between">
            <RoverLabel name={entry.name} colors={roverColorsFor(entry.id)} fallback={entry.id} />
            <span className={entry.stale ? 'text-amber-300' : 'text-emerald-300'}>{entry.stale ? 'stale' : 'ok'}</span>
          </div>
        ))}
      </details>
      <details className="text-xs text-slate-300"><summary className="cursor-pointer">Room cameras ({snapshots.rooms.length})</summary>
        {snapshots.rooms.map((entry) => (
          <div key={`room:${entry.id}`} className="flex items-center justify-between">
            <span>{entry.name}</span>
            <span className={entry.stale ? 'text-amber-300' : 'text-emerald-300'}>
              {entry.error ? 'error' : entry.stale ? 'stale' : 'ok'}
            </span>
          </div>
        ))}
      </details>
    </CardFrame>
  );
}
