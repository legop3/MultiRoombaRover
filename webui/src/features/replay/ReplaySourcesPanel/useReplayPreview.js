// Replay Preview Hook
// Purpose: Receives the tiny rolling pictures of the selected cameras while the replay panel is open.
import { useEffect, useState } from 'react';
import { useSocket } from '../../../core/socket/SocketContext.jsx';

function addFrames(current, { now, frames }, durationMs) {
  // Convert to this browser's clock so a wrong local time cannot shift the strip.
  const clockOffset = Date.now() - now;
  const byId = new Map(current.map((frame) => [frame.id, frame]));
  for (const frame of frames) {
    const id = `${frame.key}@${frame.ts}`;
    if (!byId.has(id)) byId.set(id, { ...frame, id, at: frame.ts + clockOffset });
  }
  return [...byId.values()].filter((frame) => frame.at > Date.now() - durationMs);
}

export default function useReplayPreview(keys, durationMs) {
  const socket = useSocket();
  const [frames, setFrames] = useState([]);
  const keyList = keys.join('\n');

  useEffect(() => {
    if (!keyList || !durationMs) return undefined;
    let active = true;
    const receive = (payload) => {
      if (active) setFrames((current) => addFrames(current, payload, durationMs));
    };
    const watch = () => socket.emit('replayPreview:watch', { keys: keyList.split('\n') }, receive);

    socket.on('replayPreview:frames', receive);
    // The server forgets the selection when a connection drops.
    socket.on('connect', watch);
    if (socket.connected) watch();
    return () => {
      active = false;
      socket.off('replayPreview:frames', receive);
      socket.off('connect', watch);
      if (socket.connected) socket.emit('replayPreview:watch', { keys: [] });
    };
  }, [durationMs, keyList, socket]);

  return frames;
}
