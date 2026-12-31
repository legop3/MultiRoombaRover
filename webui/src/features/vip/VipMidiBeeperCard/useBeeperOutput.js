// Beeper Output Hook
// Purpose: Sends notes to the rover's beeper and counts what was sent or skipped. Shared by file and live playback.
import { useCallback, useRef, useState } from 'react';
import { useControlActions } from '../../../core/controls/index.js';
import { BEEPER_READY_GUARD_MS } from './constants.js';
import { clampRoombaDurationTicks, clampRoombaNote, getNow, roombaTicksToMs } from './midiBeeperUtils.js';

const NO_NOTES = { sent: 0, dropped: 0 };

export default function useBeeperOutput(roverId) {
  const { sendSong } = useControlActions();
  const [message, setMessage] = useState('');
  const [stats, setStats] = useState(NO_NOTES);
  const busyUntilRef = useRef(0);

  const resetStats = useCallback(() => setStats(NO_NOTES), []);

  // Sends one Roomba song. Every note in it counts as sent or skipped together.
  const send = useCallback(
    (notes, durationMs) => {
      const sent = Boolean(roverId && sendSong(notes, { slot: 0 }));
      if (!roverId) setMessage('Take control of your rover first.');
      if (sent) busyUntilRef.current = getNow() + durationMs + BEEPER_READY_GUARD_MS;
      const counter = sent ? 'sent' : 'dropped';
      setStats((prev) => ({ ...prev, [counter]: prev[counter] + notes.length }));
      return sent;
    },
    [roverId, sendSong],
  );

  const sendNote = useCallback(
    (note, duration) => {
      if (roverId && getNow() < busyUntilRef.current) {
        /*
          The server and Roomba will accept fast commands, but the Roomba song
          player drops a song while it is already playing one. This local gate
          chooses an intentional skip instead of sending a command that is very
          likely to disappear silently.
        */
        setStats((prev) => ({ ...prev, dropped: prev.dropped + 1 }));
        return false;
      }
      const ticks = clampRoombaDurationTicks(duration);
      return send([{ note: clampRoombaNote(note), duration: ticks }], roombaTicksToMs(ticks));
    },
    [roverId, send],
  );

  const sendChunk = useCallback(
    (chunk) => {
      const notes = Array.isArray(chunk?.notes) ? chunk.notes : [];
      if (!notes.length) return false;
      /*
        File playback sends a complete Roomba song definition instead of racing
        individual note commands against the beeper's busy state. The Roomba can
        play up to 16 notes from one accepted command, so the browser only has
        to time phrase boundaries instead of every single note.
      */
      return send(notes, Number(chunk.durationMs) || 0);
    },
    [send],
  );

  return { message, setMessage, stats, resetStats, sendNote, sendChunk };
}
