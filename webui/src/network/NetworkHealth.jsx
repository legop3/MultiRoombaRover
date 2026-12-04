import { useEffect, useState } from 'react';

import NetworkChart from './NetworkChart.jsx';


export default function NetworkHealth({ socket, minutes = 30 }) {
  const [data, setData] = useState(null);
  const [selected] = useState(() => Number(new URLSearchParams(location.search).get('incident')) || null);
  const [online, setOnline] = useState(socket.connected);
  useEffect(() => {
    function watch() { setOnline(socket.connected); if (socket.connected) socket.emit('network:watch'); }
    function offline() { setOnline(false); }
    function update({ sample, events, incident }) {
      setData(prev => prev && ({ ...prev, samples: [...prev.samples.filter(s => s.ts > sample.ts - 30 * 60_000), sample],
        events: [...prev.events.filter(e => e.ts > sample.ts - 30 * 60_000), ...events],
        incidents: incident ? [incident, ...prev.incidents.filter(i => i.id !== incident.id)].slice(0, 50) : prev.incidents }));
    }
    socket.on('network:init', setData);
    socket.on('network:update', update);
    socket.on('network:reset', watch);
    socket.on('connect', watch);
    socket.on('disconnect', offline);
    watch();
    return () => {
      socket.off('network:init', setData); socket.off('network:update', update); socket.off('network:reset', watch);
      socket.off('connect', watch); socket.off('disconnect', offline);
      if (socket.connected) socket.emit('network:leave');
    };
  }, [socket]);
  const last = data?.samples.at(-1);
  const incident = data?.incidents.find(i => i.id === selected);
  const markers = incident?.events || data?.events || [];
  const active = data?.incidents.find(item => !item.ended);
  const status = !online ? 'Server disconnected' : !data ? 'Connecting' : !data.enabled ? 'Monitoring disabled'
    : last?.error ? 'Router unavailable' : active?.title || (last?.mbps == null ? 'Waiting for router' : 'Monitoring');
  if (!data?.enabled) return <section className="h-dvh bg-black p-3 text-neutral-200">
    <h1 className="text-lg font-semibold">Network health</h1><p>{status}</p>
  </section>;
  return <section className="relative isolate h-dvh w-full bg-black font-sans text-neutral-100 tabular-nums">
    <NetworkChart minutes={minutes} samples={incident?.timeline || data.samples} capacity={incident?.capacity || data.capacity}
      events={markers} incidents={data.incidents} status={incident?.title || last?.error || status} />
  </section>;
}
