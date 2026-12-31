import { useEffect, useRef, useState } from 'react';

import NetworkChart from './NetworkChart.jsx';


export default function NetworkHealth({ socket, minutes = 30, onAlert }) {
  const alert = useRef(onAlert);
  alert.current = onAlert;
  const [data, setData] = useState(null);
  const [selected] = useState(() => Number(new URLSearchParams(location.search).get('incident')) || null);
  const [online, setOnline] = useState(socket.connected);
  useEffect(() => {
    let capacity, above, lastDrop = 0;
    function init(snapshot) {
      capacity = snapshot.capacity;
      above = snapshot.samples.at(-1)?.mbps >= capacity;
      setData(snapshot);
    }
    function watch() { setOnline(socket.connected); if (socket.connected) socket.emit('network:watch'); }
    function offline() { setOnline(false); }
    function update({ sample, events, incident }) {
      if (sample.mbps != null && capacity > 0) {
        if (sample.mbps >= capacity && !above) alert.current?.('soundLimit');
        above = sample.mbps >= capacity;
      }
      if (events.some(e => e.kind === 'drop' || e.kind.endsWith(':drop') || e.kind.endsWith(':timeout'))) {
        if (sample.ts-lastDrop > 10000) alert.current?.('soundDrop');
        lastDrop = sample.ts;
      }
      setData(prev => prev && ({ ...prev, samples: [...prev.samples.filter(s => s.ts > sample.ts - 30 * 60_000), sample],
        events: [...prev.events.filter(e => e.ts > sample.ts - 30 * 60_000), ...events],
        incidents: incident ? [incident, ...prev.incidents.filter(i => i.id !== incident.id)].slice(0, 50) : prev.incidents }));
    }
    socket.on('network:init', init);
    socket.on('network:update', update);
    socket.on('network:reset', watch);
    socket.on('connect', watch);
    socket.on('disconnect', offline);
    watch();
    return () => {
      socket.off('network:init', init); socket.off('network:update', update); socket.off('network:reset', watch);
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
  if (selected && !incident) return <section className="h-dvh bg-black p-3 text-neutral-200">
    <p>This incident is no longer in the saved network history.</p>
  </section>;
  return <section className="relative isolate h-dvh w-full bg-black font-sans text-neutral-100 tabular-nums">
    <NetworkChart incident={incident} minutes={minutes} samples={incident?.timeline || data.samples} capacity={incident?.capacity || data.capacity}
      events={markers} incidents={incident ? [incident] : data.incidents} status={incident?.title || last?.error || status} />
  </section>;
}
