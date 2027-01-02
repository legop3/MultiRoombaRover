import { useState } from 'react';
import CardFrame from '../../ui/CardFrame.jsx';
import { useSessionActions, useSessionSelector } from '../../core/session/SessionContext.jsx';

export default function RoverSstv({ roverId }) {
  const { sendRoverSstv, stopRoverSstv } = useSessionActions();
  const sending = useSessionSelector(state => Boolean(state.session?.roverSstv?.[roverId]));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function run(action) {
    setPending(true);
    setError('');
    try { await action(roverId); }
    catch (failure) { setError(failure.message); }
    finally { setPending(false); }
  }

  return (
    <CardFrame title="SSTV" bodyClassName="space-y-1 p-1 text-sm">
      <p className="text-xs">Send a camera snapshot through the rover speaker · about 36 seconds</p>
      <div className="flex flex-wrap gap-0.5">
        <button type="button" className="button-dark" disabled={sending || pending}
          onClick={() => void run(sendRoverSstv)}>Send</button>
        <button type="button" className="button-danger" disabled={!sending || pending}
          onClick={() => void run(stopRoverSstv)}>Stop</button>
      </div>
      {sending && <p role="status" className="text-xs text-slate-400">Sending snapshot</p>}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </CardFrame>
  );
}
