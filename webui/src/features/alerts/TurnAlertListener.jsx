// Turn Alert Listener
// Purpose: Defines the Turn Alert Listener module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useEffect, useRef } from 'react';
import turnSound from '../../assets/turn_alert.mp3';
import { useSessionActions, useSessionSelector } from '../../core/session/SessionContext.jsx';
import useAlertVolume from '../../hooks/useAlertVolume.js';

function useAudio(src, volume = 1) {
  const audioRef = useRef(null);
  useEffect(() => {
    audioRef.current = new Audio(src);
    audioRef.current.volume = volume;
    audioRef.current.load();
  }, [src, volume]);
  const play = () => {
    if (!audioRef.current) return;
    audioRef.current.volume = volume;
    audioRef.current.currentTime = 0;
    audioRef.current.play().catch(() => {});
  };
  return play;
}

export default function TurnAlertListener() {
  const socketId = useSessionSelector((state) => state.session?.socketId || null);
  const roster = useSessionSelector((state) => state.session?.roster || []);
  const { pushAlert } = useSessionActions();
  const effectiveAlertVolume = useAlertVolume();
  const playSound = useAudio(turnSound, effectiveAlertVolume);
  const seenRoversRef = useRef(new Set());

  useEffect(() => {
    if (!socketId) return;
    const newlyMine = [];
    roster.forEach((rover) => {
      const roverId = String(rover.id);
      if (!rover.turn?.ownsControl) return;
      if (!seenRoversRef.current.has(roverId)) {
        newlyMine.push(roverId);
        seenRoversRef.current.add(roverId);
      }
    });
    for (const roverId of seenRoversRef.current) {
      if (!roster.some((rover) => String(rover.id) === roverId && rover.turn?.ownsControl)) {
        seenRoversRef.current.delete(roverId);
      }
    }
    if (newlyMine.length === 0) return;
    newlyMine.forEach((roverId) => {
      const roverName = roster.find((r) => String(r.id) === String(roverId))?.name || roverId;
      pushAlert({
        title: 'Your turn!',
        message: `You now control ${roverName}.`,
        color: '#ff5722',
      });
    });
    playSound();
  }, [playSound, pushAlert, roster, socketId]);

  return null;
}
