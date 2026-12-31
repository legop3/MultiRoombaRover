// Rover Commands
// Purpose: Builds the command packets for one rover, keeping every value inside the range the rover accepts.
import {
  AUX_LIMITS,
  OI_COMMANDS,
  SONG_DEFAULT_DURATION,
  SONG_DEFAULT_NOTE,
  SONG_NOTE_RANGE,
} from './constants.js';
import { bytesToBase64, clampRange } from './controlMath.js';

export function createRoverCommands(socket, roverId) {
  function emitCommand(payload, cb) {
    if (!roverId || !socket.connected) {
      cb?.({ error: 'Rover control connection unavailable' });
      return;
    }
    if (cb) {
      socket.timeout(5000).emit('command', { roverId, ...payload }, (error, result) => {
        cb(error ? { error: 'Rover command acknowledgement timed out' } : result);
      });
    } else {
      socket.emit('command', { roverId, ...payload });
    }
  }

  function enableSensorStream() {
    emitCommand({ type: 'sensorStream', data: { sensorStream: { enable: true } } });
  }

  function sendDriveDirect(speeds) {
    emitCommand({
      type: 'drive',
      data: {
        driveDirect: {
          left: clampRange(speeds?.left ?? 0, [-500, 500]),
          right: clampRange(speeds?.right ?? 0, [-500, 500]),
        },
      },
    });
  }

  function sendAuxMotors({ main = 0, side = 0, vacuum = 0 } = {}) {
    if (!roverId) return null;
    const motorPwm = {
      main: clampRange(main, AUX_LIMITS.main),
      side: clampRange(side, AUX_LIMITS.side),
      vacuum: clampRange(vacuum, AUX_LIMITS.vacuum),
    };
    emitCommand({ type: 'motors', data: { motorPwm } });
    return motorPwm;
  }

  function sendServoAngle(angle) {
    emitCommand({ type: 'servo', data: { servo: { angle } } });
  }

  function sendOiCommand(keyOrBytes) {
    const bytes = Array.isArray(keyOrBytes) ? keyOrBytes : OI_COMMANDS[keyOrBytes];
    if (!roverId || !bytes) return;
    emitCommand({ type: 'raw', data: { raw: bytesToBase64(bytes) } });
    enableSensorStream();
  }

  function sendHeadlight(action) {
    emitCommand({ type: 'headlight', data: { headlight: { action } } });
  }

  function sendLaser(action) {
    emitCommand({ type: 'laser', data: { laser: { action } } });
  }

  function sendHorn(horn) {
    emitCommand({ type: 'horn', data: { horn } });
  }

  function sendPeripheralControl(peripheralId, controlId, value) {
    if (!roverId || !peripheralId || !controlId) return null;
    const peripheral = { id: peripheralId, control: controlId, value };
    // Peripheral commands deliberately use the same command envelope as all
    // other rover actuation. This keeps turn authorization, acknowledgements,
    // and rover WebSocket routing in the server's existing command boundary.
    emitCommand({ type: 'peripheral', data: { peripheral } });
    return peripheral;
  }

  function sendSong(notes = [], options = {}) {
    if (!roverId) return null;
    const prepared =
      Array.isArray(notes) && notes.length > 0
        ? notes
        : [{ note: SONG_DEFAULT_NOTE, duration: SONG_DEFAULT_DURATION }];
    const payloadNotes = prepared.slice(0, 16).map((entry) => ({
      note: clampRange(Math.round(entry?.note ?? SONG_DEFAULT_NOTE), SONG_NOTE_RANGE),
      duration: clampRange(Math.round(entry?.duration ?? SONG_DEFAULT_DURATION), [1, 255]),
    }));
    emitCommand({
      type: 'song',
      data: { song: { notes: payloadNotes, slot: options.slot, loop: options.loop } },
    });
    return payloadNotes;
  }

  return {
    emitCommand,
    enableSensorStream,
    sendDriveDirect,
    sendAuxMotors,
    sendServoAngle,
    sendOiCommand,
    sendHeadlight,
    sendLaser,
    sendHorn,
    sendPeripheralControl,
    sendSong,
  };
}
