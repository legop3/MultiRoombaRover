export default function SpectatorQueueHud({ turn, className = '' }) {
  const waiting = turn?.queue?.filter(entry => entry.socketId !== turn.currentId);
  return (
    <section aria-label="Turn queue" className={`min-w-0 bg-black/60 px-1.5 py-1 text-xs leading-tight text-white ${className}`}>
      <strong>Queue</strong>
      {waiting?.length ? (
        <ol className="list-inside list-decimal">
          {waiting.map(entry => <li key={entry.socketId} className="truncate">{entry.name || 'Guest'}</li>)}
        </ol>
      ) : <span className="ml-1 text-slate-300">{waiting ? 'Empty' : 'Unavailable'}</span>}
    </section>
  );
}
