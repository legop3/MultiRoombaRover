import { useEffect, useState } from 'react';
import { FaMicrophone } from 'react-icons/fa';
import { useMicConnectionNotice } from '../audio/RoverMic/connectionNotice.js';

const LABELS = {
  permission: 'Requesting microphone access…',
  connecting: 'Connecting mic…',
  reconnecting: 'Reconnecting mic…',
  ready: 'Mic connected',
  error: 'Mic couldn’t connect',
};

export default function MicConnectionNotice() {
  const notice = useMicConnectionNotice();
  const [lastNotice, setLastNotice] = useState(null);
  useEffect(() => {
    if (notice) setLastNotice(notice);
  }, [notice]);
  const display = notice ?? lastNotice;
  return (
    <div role="status" aria-hidden={!notice}
      className={`pointer-events-none absolute left-1/2 top-2 z-50 flex max-w-[90%] -translate-x-1/2 items-center gap-1 rounded-md border bg-neutral-900/90 px-2 py-1 text-xs font-semibold text-white shadow-xl transition-opacity duration-300 motion-reduce:transition-none ${display?.status === 'error' ? 'border-red-500/70' : 'border-neutral-700'} ${notice ? 'opacity-100' : 'opacity-0'}`}>
      <FaMicrophone className="shrink-0" aria-hidden="true" />
      {display && (
        <div className="break-words">
          <div>{LABELS[display.status]}</div>
          {display.reason && <div className="font-normal text-red-200">{display.reason}</div>}
        </div>
      )}
    </div>
  );
}
