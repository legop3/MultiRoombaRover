// Automatic Room Lights Hook
// Purpose: Turns the room lights on when driving starts, unless an admin has locked them.
import { useCallback, useEffect, useRef } from 'react';
import { useSessionActions, useSessionSelector } from '../session/SessionContext.jsx';

const NO_ENTITIES = [];

export default function useAutomaticRoomLights(mode) {
  const entities = useSessionSelector((state) => state.session?.homeAssistant?.entities ?? NO_ENTITIES);
  const lockedOn = useSessionSelector((state) => Boolean(state.session?.homeAssistant?.lightPolicy?.lockedOn));
  const locked = useSessionSelector((state) => Boolean(state.session?.homeAssistant?.lightPolicy?.locked)) || lockedOn;
  const { homeAssistantSetState } = useSessionActions();
  const previousModeRef = useRef(null);
  // Set when driving starts before Home Assistant has reported its lights.
  const pendingRef = useRef(false);

  const turnOnRoomLights = useCallback(() => {
    pendingRef.current = entities.length === 0;
    /*
      Automatic drive-mode lighting is convenience behavior for the open room.
      A room-light lock is an explicit policy decision, including locked-off,
      so this helper must not issue any Home Assistant commands while that
      policy is active. Admins can still use the dedicated room lights when
      they need to override individual lamps.
    */
    if (locked) return;
    entities
      .filter(
        (entity) =>
          (entity.type === 'light' || entity.type === 'switch') &&
          entity.available !== false &&
          entity.state !== 'on',
      )
      .forEach((entity) => {
        homeAssistantSetState(entity.id, 'on').catch(() => {});
      });
  }, [entities, homeAssistantSetState, locked]);

  useEffect(() => {
    const previousMode = previousModeRef.current;
    previousModeRef.current = mode;
    const startedDriving = previousMode !== 'drive' && mode === 'drive';
    const lightsArrived = pendingRef.current && entities.length > 0;
    if (startedDriving || lightsArrived) turnOnRoomLights();
  }, [entities, mode, turnOnRoomLights]);

  return { turnOnRoomLights, lockedOn };
}
