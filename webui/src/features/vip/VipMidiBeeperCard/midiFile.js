// MIDI File Reader
// Purpose: Parses an uploaded MIDI file into tracks, channels and timed notes.
import { parseMidi } from 'midi-file';
import { ROOMBA_DURATION_TICK_MS } from './constants.js';
import { buildPlayableParts } from './playableParts.js';

function formatTrackLabel(index, name, noteCount, channels = []) {
  const cleanName = String(name || '').trim();
  const prefix = cleanName || `Track ${index + 1}`;
  const channelLabel = channels.length > 1 ? `, ${channels.length} channels` : channels.length === 1 ? ', 1 channel' : '';
  return `${prefix} (${noteCount} notes${channelLabel})`;
}

function collectAbsoluteEvents(track = []) {
  let tick = 0;
  return track.map((event) => {
    tick += Number(event?.deltaTime) || 0;
    return { ...event, absoluteTick: tick };
  });
}

function createTempoMap(parsed) {
  const tempoEvents = [];

  /*
    MIDI tempo is global for normal format-1 files, and tempo events often sit
    in track 0 while the notes live in a later track. Reading tempo changes from
    every track gives selected-track playback the same timing map without
    requiring server work or a heavier sequencer library.
  */
  (parsed?.tracks || []).forEach((track) => {
    collectAbsoluteEvents(track).forEach((event) => {
      if (event.type !== 'setTempo') return;
      tempoEvents.push({
        tick: event.absoluteTick,
        microsecondsPerBeat: Number(event.microsecondsPerBeat) || 500000,
      });
    });
  });

  tempoEvents.sort((a, b) => a.tick - b.tick);
  if (!tempoEvents.length || tempoEvents[0].tick !== 0) {
    tempoEvents.unshift({ tick: 0, microsecondsPerBeat: 500000 });
  }

  return tempoEvents;
}

function tickToMs(tick, tempoMap, ticksPerBeat) {
  let elapsedMs = 0;
  let previousTick = 0;
  let microsecondsPerBeat = 500000;

  /*
    Tempo changes are piecewise-linear: each segment uses the tempo active at
    the start of that segment. This loop is intentionally small and direct
    because MIDI files for this feature are expected to be short, and clarity is
    more important than caching every possible tick conversion.
  */
  for (const tempo of tempoMap) {
    if (tempo.tick > tick) break;
    const deltaTicks = Math.max(0, tempo.tick - previousTick);
    elapsedMs += (deltaTicks / ticksPerBeat) * (microsecondsPerBeat / 1000);
    previousTick = tempo.tick;
    microsecondsPerBeat = tempo.microsecondsPerBeat;
  }

  const remainingTicks = Math.max(0, tick - previousTick);
  return elapsedMs + (remainingTicks / ticksPerBeat) * (microsecondsPerBeat / 1000);
}

function extractTrackNotes(track = [], tempoMap, ticksPerBeat) {
  const absoluteEvents = collectAbsoluteEvents(track);
  const activeNotes = new Map();
  const notes = [];
  let trackName = '';

  absoluteEvents.forEach((event) => {
    if (event.type === 'trackName' && event.text) {
      trackName = String(event.text);
      return;
    }

    if (event.type !== 'noteOn' && event.type !== 'noteOff') return;

    const channel = Number(event.channel) || 0;
    const noteNumber = Number(event.noteNumber);
    if (!Number.isFinite(noteNumber)) return;
    const key = `${channel}:${noteNumber}`;
    const velocity = Number(event.velocity) || 0;
    const isNoteStart = event.type === 'noteOn' && velocity > 0;

    if (isNoteStart) {
      /*
        A repeated note-on for the same note/channel before note-off is unusual
        but possible. Replacing the active note keeps the parser from creating a
        negative or huge duration if the file is messy.
      */
      activeNotes.set(key, {
        channel,
        noteNumber,
        startTick: event.absoluteTick,
        velocity,
      });
      return;
    }

    const active = activeNotes.get(key);
    if (!active) return;
    activeNotes.delete(key);

    const startMs = tickToMs(active.startTick, tempoMap, ticksPerBeat);
    const endMs = tickToMs(event.absoluteTick, tempoMap, ticksPerBeat);
    notes.push({
      channel: active.channel,
      noteNumber: active.noteNumber,
      velocity: active.velocity,
      startMs,
      durationMs: Math.max(ROOMBA_DURATION_TICK_MS, endMs - startMs),
    });
  });

  notes.sort((a, b) => a.startMs - b.startMs || b.noteNumber - a.noteNumber);
  return { trackName, notes };
}

function summarizeChannels(notes = []) {
  const counts = new Map();

  notes.forEach((note) => {
    const channel = Number(note?.channel);
    if (!Number.isInteger(channel)) return;
    const previous = counts.get(channel) || {
      noteCount: 0,
      minNote: 127,
      maxNote: 0,
      noteTotal: 0,
    };
    previous.noteCount += 1;
    previous.minNote = Math.min(previous.minNote, Number(note.noteNumber) || previous.minNote);
    previous.maxNote = Math.max(previous.maxNote, Number(note.noteNumber) || previous.maxNote);
    previous.noteTotal += Number(note.noteNumber) || 0;
    counts.set(channel, previous);
  });

  return Array.from(counts.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([channel, summary]) => ({
      channel,
      noteCount: summary.noteCount,
      minNote: summary.minNote,
      maxNote: summary.maxNote,
      averageNote: summary.noteCount > 0 ? summary.noteTotal / summary.noteCount : 0,
      // MIDI channels are zero-based in the file data, but musicians and most
      // MIDI tools display them as 1-16. Keeping both avoids off-by-one logic in
      // the UI and makes channel 10 percussion obvious.
      label: `Ch ${channel + 1}`,
      isPercussion: channel === 9,
    }));
}

export async function parseMidiFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parsed = parseMidi(bytes);
  const ticksPerBeat = Number(parsed?.header?.ticksPerBeat || parsed?.header?.timeDivision || 0);
  if (!ticksPerBeat || ticksPerBeat < 0) {
    throw new Error('Only beat-based MIDI timing is supported.');
  }

  const tempoMap = createTempoMap(parsed);
  const tracks = (parsed.tracks || []).map((track, index) => {
    const extracted = extractTrackNotes(track, tempoMap, ticksPerBeat);
    const channels = summarizeChannels(extracted.notes);
    return {
      index,
      name: extracted.trackName,
      label: formatTrackLabel(index, extracted.trackName, extracted.notes.length, channels),
      notes: extracted.notes,
      noteCount: extracted.notes.length,
      channels,
    };
  });
  const parts = buildPlayableParts(tracks);

  return {
    fileName: file.name,
    format: parsed.header?.format,
    ticksPerBeat,
    tracks,
    parts,
  };
}
