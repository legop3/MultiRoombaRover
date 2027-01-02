// Button Finder
// Purpose: Identifies a physical button by listening while the administrator presses it.
import { useEffect, useState } from 'react';
import CardFrame from '../../../../ui/CardFrame.jsx';
import { listenForHomeAssistantButtons, stopListeningForHomeAssistantButtons } from '../../api.js';

const MAX_PRESSES = 8;

export default function ButtonFinder({ socket, connected, onAdd }) {
  const [listening, setListening] = useState(false);
  const [ready, setReady] = useState(false);
  const [presses, setPresses] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!listening) return undefined;
    let timer;
    let active = true;
    const handlePress = (press) => setPresses((current) => [
      press, ...current.filter((entry) => entry.label !== press.label),
    ].slice(0, MAX_PRESSES));
    socket.on('homeAssistantAdmin:press', handlePress);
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
      stopListeningForHomeAssistantButtons(socket).catch(() => {});
    };
  }, [listening, socket]);

  return (
    <CardFrame title="Find a button" bodyClassName="space-y-0.5 p-1 text-sm" clipOverflow={false}>
      <p className="text-slate-300">Start listening, then press the real button. If a button does not appear, press it once and start listening again.</p>
      <button type="button" className="button-dark" disabled={!connected} onClick={() => {
        setError('');
        setListening(!listening);
      }}>{listening ? 'Stop listening' : 'Listen for presses'}</button>
      <p role="status">{error || (listening ? (ready ? 'Listening. Press the button now.' : 'Starting…') : '')}</p>
      {presses.map(({ label, ...source }) => (
        <div key={label} className="flex flex-wrap items-center gap-0.5">
          <button type="button" className="button-dark text-xs" onClick={() => onAdd(source)}>Add mapping</button>
          <span>{label}</span>
        </div>
      ))}
    </CardFrame>
  );
}
