// Application Lifecycle Hook
// Purpose: Follows the container controller's state and command output, resuming after reconnects.
import { useEffect, useRef, useState } from 'react';
import { getApplicationLifecycleStatus } from '../api.js';

export default function useApplicationLifecycle(socket) {
  const [lifecycle, setLifecycle] = useState(null);
  const [lifecycleError, setLifecycleError] = useState('');
  const [online, setOnline] = useState(socket.connected);
  const [output, setOutput] = useState('');
  // Whether the console should stay scrolled to its newest line.
  const followOutput = useRef(true);

  useEffect(() => {
    let generation = 0;
    let timer;
    let cursor = { id: '', offset: 0 };
    async function refresh(token) {
      if (!socket.connected || token !== generation) return;
      let delay = 1000;
      try {
        const { lifecycle: next } = await getApplicationLifecycleStatus(socket, cursor);
        if (token !== generation) return;
        setLifecycle(next);
        if (next.available) {
          const append = next.operationId === cursor.id;
          if (!append) followOutput.current = true;
          setOutput((previous) => (append ? previous : '') + (next.output || ''));
          cursor = { id: next.operationId || '', offset: next.nextOffset || 0 };
          if (next.more) delay = 0;
        }
        setLifecycleError('');
      } catch (error) {
        if (token === generation) setLifecycleError(error.message);
      }
      if (token === generation) timer = window.setTimeout(() => refresh(token), delay);
    }
    function connectionChanged() {
      window.clearTimeout(timer);
      setOnline(socket.connected);
      refresh(++generation);
    }
    socket.on('connect', connectionChanged);
    socket.on('disconnect', connectionChanged);
    connectionChanged();
    return () => {
      generation++;
      window.clearTimeout(timer);
      socket.off('connect', connectionChanged);
      socket.off('disconnect', connectionChanged);
    };
  }, [socket]);

  return { lifecycle, setLifecycle, lifecycleError, setLifecycleError, online, output, followOutput };
}
