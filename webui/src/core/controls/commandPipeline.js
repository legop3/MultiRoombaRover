// Control Command Pipeline
// Purpose: Gives the controls the assigned rover's hardware and the commands that reach it.
import { useMemo } from 'react';
import { useSocket } from '../socket/SocketContext.jsx';
import { useSessionSelector } from '../session/SessionContext.jsx';
import { createRoverCommands } from './roverCommands.js';

export function useCommandPipeline() {
  const socket = useSocket();
  const roverId = useSessionSelector((state) => state.session?.assignment?.roverId ?? null);
  const permissions = useSessionSelector(state => state.session?.permissions);
  const roster = useSessionSelector((state) => state.session?.roster ?? []);

  const rosterEntry = useMemo(() => {
    if (!roverId || !Array.isArray(roster)) return null;
    return roster.find((entry) => String(entry.id) === String(roverId)) || null;
  }, [roverId, roster]);

  const servoConfig = useMemo(() => {
    if (!permissions?.['rover.use-accessories'] || !rosterEntry?.cameraServo || !rosterEntry.cameraServo.enabled) return null;
    return rosterEntry.cameraServo;
  }, [rosterEntry, permissions?.['rover.use-accessories']]);

  const headlight = useMemo(() => {
    if (!permissions?.['rover.use-accessories'] || !rosterEntry?.headlight || !rosterEntry.headlight.enabled) return null;
    return rosterEntry.headlight;
  }, [rosterEntry, permissions?.['rover.use-accessories']]);

  const laser = useMemo(() => {
    if (!permissions?.['rover.use-accessories'] || !rosterEntry?.laser || !rosterEntry.laser.enabled) return null;
    return rosterEntry.laser;
  }, [rosterEntry, permissions?.['rover.use-accessories']]);

  const horn = Boolean(permissions?.['rover.sound-horn'] && rosterEntry?.media?.audioPlayback?.enabled);

  const peripherals = useMemo(
    () => (Array.isArray(rosterEntry?.peripherals) ? rosterEntry.peripherals : []),
    [rosterEntry],
  );

  const roverState = rosterEntry?.roverState ?? null;
  const commands = useMemo(() => createRoverCommands(socket, roverId), [socket, roverId]);

  return useMemo(
    () => ({ roverId, rosterEntry, servoConfig, headlight, roverState, laser, horn, peripherals, ...commands }),
    [roverId, rosterEntry, servoConfig, headlight, roverState, laser, horn, peripherals, commands],
  );
}
