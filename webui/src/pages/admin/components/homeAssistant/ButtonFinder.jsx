// Button Finder
// Purpose: Identifies a physical button by listening while the administrator presses it.
import { useEffect, useState } from 'react';
import CardFrame from '../../../../ui/CardFrame.jsx';
import { listenForHomeAssistantButtons, stopListeningForHomeAssistantButtons } from '../../api.js';

const MAX_SHOWN = 20;

export default function ButtonFinder({ socket, connected, mappedSignals, onAdd }) {
  const [listening, setListening] = useState(false);
  const [ready, setReady] = useState(false);
  const [presses, setPresses] = useState([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!listening) return undefined;
    let timer;
    let active = true;
    // The newest press stays on top, and its count shows that repeats arrive too.
    const handlePress = (press) => setPresses((current) => {
      const previous = current.find(({ signal }) => signal === press.signal);
      return [{ ...press, count: (previous?.count || 0) + 1 }, ...current.filter((entry) => entry !== previous)];
    });
    const handleFailure = (failure) => {
      setError(failure.error);
      setListening(false);
    };
    socket.on('homeAssistantAdmin:press', handlePress);
    socket.on('homeAssistantAdmin:listeningFailed', handleFailure);
    listenForHomeAssistantButtons(socket)
      .then(({ durationMs }) => {
        if (!active) return;
        setReady(true);
        timer = setTimeout(() => setListening(false), durationMs);
      })
      .catch((listenError) => {
        if (!active) return;
        setError(listenError.message);
        setListening(false);
      });
    return () => {
      active = false;
      setReady(false);
      clearTimeout(timer);
      socket.off('homeAssistantAdmin:press', handlePress);
      socket.off('homeAssistantAdmin:listeningFailed', handleFailure);
      stopListeningForHomeAssistantButtons(socket).catch(() => {});
    };
  }, [listening, socket]);

  const words = search.trim().toLowerCase();
  const shown = presses
    .filter(({ name, detail }) => `${name} ${detail}`.toLowerCase().includes(words))
    .slice(0, MAX_SHOWN);

  return (
    <CardFrame title="Find a button" bodyClassName="space-y-0.5 p-1 text-sm" clipOverflow={false}>
      <p className="text-slate-300">Click listen, wait until it says to press, then press the real button. Anything that happens in Home Assistant shows up here.</p>
      <div className="flex flex-wrap items-center gap-0.5">
        <button type="button" className="button-dark" disabled={!connected} onClick={() => {
          setError('');
          if (!listening) setPresses([]);
          setListening(!listening);
        }}>{listening ? 'Stop listening' : 'Listen for presses'}</button>
        <span role="status">{error || (listening ? (ready ? 'Press the button now.' : 'Getting ready, do not press yet…') : '')}</span>
      </div>
      {presses.length ? (
        <input className="field-input w-full max-w-md" type="search" value={search} placeholder="Search results"
          aria-label="Search results" onChange={(event) => setSearch(event.target.value)} />
      ) : null}
      {shown.map(({ signal, name, detail, count }) => (
        <div key={signal} className="flex flex-wrap items-center gap-0.5">
          <button type="button" className="button-dark text-xs" disabled={mappedSignals.includes(signal)}
            onClick={() => onAdd({ signal, name })}>{mappedSignals.includes(signal) ? 'Added' : 'Add button'}</button>
          <span>{name}{count > 1 ? ` (${count} times)` : ''}</span>
          <span className="text-xs text-slate-400">{detail}</span>
        </div>
      ))}
    </CardFrame>
  );
}
