// Barcode Game State Hook
// Purpose: Subscribes only interested pages/components to barcode game state.
// Scope: Keeps scanner-game traffic out of the global session tree so unrelated
// UI pages do not receive or retain barcode game data.
import { useCallback, useMemo } from 'react';
import { useSocket } from '../../../core/socket/SocketContext.jsx';
import useSocketStateFeed from '../../../hooks/useSocketStateFeed.js';

const EMPTY_BARCODE_GAME_STATE = {
  activeGameId: null,
  games: [],
  activeGame: null,
  participants: [],
  counters: {
    objects: [],
    rovers: [],
    codes: [],
  },
  recentEvents: [],
  ownPlayer: null,
};

function normalizeState(payload = {}) {
  return {
    ...EMPTY_BARCODE_GAME_STATE,
    ...(payload && typeof payload === 'object' ? payload : {}),
    games: Array.isArray(payload?.games) ? payload.games : [],
    participants: Array.isArray(payload?.participants) ? payload.participants : [],
    counters: {
      ...EMPTY_BARCODE_GAME_STATE.counters,
      ...(payload?.counters && typeof payload.counters === 'object' ? payload.counters : {}),
    },
    recentEvents: Array.isArray(payload?.recentEvents) ? payload.recentEvents : [],
  };
}

export default function useBarcodeGameState() {
  const socket = useSocket();
  const { state, setState, connectionState } = useSocketStateFeed({
    stateEvent: 'barcodeGame:state',
    subscribeEvent: 'barcodeGame:subscribe',
    normalize: normalizeState,
  });

  const voteForGame = useCallback(
    (gameId) =>
      new Promise((resolve, reject) => {
        socket.emit('barcodeGame:vote', { gameId }, (response = {}) => {
          if (response.error) {
            reject(new Error(response.error));
            return;
          }
          if (response.state) {
            setState(normalizeState(response.state));
          }
          resolve(response);
        });
      }),
    [setState, socket],
  );

  return useMemo(
    () => ({
      state,
      connectionState,
      voteForGame,
    }),
    [connectionState, state, voteForGame],
  );
}
