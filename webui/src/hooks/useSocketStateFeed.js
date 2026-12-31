// Socket State Feed Hook
// Purpose: Subscribes to one server-owned state broadcast and reports whether the copy on screen is current.
// Scope: Owns resubscribe, staleness and connection tracking; callers supply event names and payload normalization.
import { useEffect, useState } from 'react';
import { useSocket } from '../core/socket/SocketContext.jsx';

const STATE_STALE_MS = 10 * 1000;
const RESUBSCRIBE_MS = 5 * 1000;

// `normalize` must have a stable identity, otherwise every render resubscribes.
export default function useSocketStateFeed({ stateEvent, subscribeEvent, normalize }) {
  const socket = useSocket();
  const [state, setState] = useState(() => normalize());
  const [connectionState, setConnectionState] = useState({
    connected: Boolean(socket.connected),
    stale: true,
    lastReceivedAt: null,
  });

  useEffect(() => {
    let disposed = false;
    let lastReceivedAt = 0;

    function handleState(payload = {}) {
      if (disposed) return;
      lastReceivedAt = Date.now();
      setState(normalize(payload));
      setConnectionState({
        connected: Boolean(socket.connected),
        stale: false,
        lastReceivedAt,
      });
    }

    function subscribe() {
      // Socket.io rooms are server-side state, so a reconnect needs a fresh
      // subscribe packet. Retrying the same idempotent subscribe is cheap and
      // prevents a page from getting stuck with old text after a transient
      // Wi-Fi drop or server restart.
      socket.emit(subscribeEvent, {}, (response = {}) => {
        if (response.state) {
          handleState(response.state);
          return;
        }
        setConnectionState((previous) => ({
          ...previous,
          connected: Boolean(socket.connected),
          stale: !lastReceivedAt,
        }));
      });
    }

    function handleConnect() {
      setConnectionState((previous) => ({ ...previous, connected: true, stale: !lastReceivedAt }));
      subscribe();
    }

    function handleDisconnect() {
      setConnectionState((previous) => ({ ...previous, connected: false, stale: true }));
    }

    const isStale = () => !lastReceivedAt || Date.now() - lastReceivedAt > STATE_STALE_MS;

    socket.on(stateEvent, handleState);
    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    subscribe();

    const staleTimer = window.setInterval(() => {
      const connected = Boolean(socket.connected);
      const stale = isStale();
      // Keep the same object when nothing changed so an idle page does not
      // re-render every second.
      setConnectionState((previous) => (
        previous.connected === connected && previous.stale === stale
          ? previous
          : { ...previous, connected, stale }
      ));
    }, 1000);

    const retryTimer = window.setInterval(() => {
      if (socket.connected && isStale()) subscribe();
    }, RESUBSCRIBE_MS);

    return () => {
      disposed = true;
      window.clearInterval(staleTimer);
      window.clearInterval(retryTimer);
      socket.off(stateEvent, handleState);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
    };
  }, [normalize, socket, stateEvent, subscribeEvent]);

  return { state, setState, connectionState };
}
