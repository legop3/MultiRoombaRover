// Whether chat can be spoken by whatever this user is driving: their rover, or
// the PTZ camera while they hold or are waiting for its turn.
import { useSessionSelector } from '../../core/session/SessionContext.jsx';

export default function useTtsSupported() {
  return useSessionSelector(({ session }) => {
    const roverId = session?.assignment?.roverId || null;
    const rover = session?.roster?.find((entry) => String(entry.id) === String(roverId));
    if (rover?.media?.audioPlayback?.enabled) return true;
    const ptz = session?.ptzCamera;
    return Boolean(
      session?.operatingMode === 'ptz' &&
        ptz?.audio?.enabled &&
        (ptz?.turn?.ownsControl || ptz?.turn?.turnsAhead > 0),
    );
  });
}
