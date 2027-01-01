// Song Arranger
// Purpose: Reduces several musical parts to the single beeper voice a Roomba can play, in song-sized chunks.
import {
  DEFAULT_ARPEGGIO_NOTE_TICKS,
  DEFAULT_ARPEGGIO_NOTE_LIMIT,
  DEFAULT_ARRANGER_DENSITY,
  DEFAULT_FILE_NOTE_TICKS,
  FILE_CHUNK_GAP_THRESHOLD_MS,
  MAX_FILE_NOTE_TICKS,
  ROOMBA_SONG_MAX_NOTES,
  ROOMBA_DURATION_TICK_MS,
} from './constants.js';
import {
  clampPracticalDurationTicks,
  clampRoombaNote,
  clamp,
  roombaTicksToMs,
  clampRoombaDurationTicks,
} from './roombaNotes.js';

function groupNotesForArrangement(notes = [], toleranceMs = 24) {
  const groups = [];
  let current = null;

  notes.forEach((note) => {
    if (!current || Math.abs(note.startMs - current.startMs) > toleranceMs) {
      current = { startMs: note.startMs, notes: [] };
      groups.push(current);
    }
    current.notes.push(note);
  });

  return groups;
}

function noteDurationToRoombaTicks(note, fallbackTicks, maxTicks) {
  const naturalTicks = note.durationMs / ROOMBA_DURATION_TICK_MS;
  const cap = clampPracticalDurationTicks(maxTicks || MAX_FILE_NOTE_TICKS);
  return clampPracticalDurationTicks(Math.min(cap, naturalTicks || fallbackTicks));
}

function sortBestLeadNotes(a, b) {
  return b.velocity - a.velocity || b.noteNumber - a.noteNumber;
}

function sortBestBassNotes(a, b) {
  return b.velocity - a.velocity || a.noteNumber - b.noteNumber;
}

function chooseBestNote(notes = [], role = 'melody') {
  if (!notes.length) return null;
  const sorted = [...notes].sort(role === 'bass' ? sortBestBassNotes : sortBestLeadNotes);
  return sorted[0] || null;
}

function selectedPartsById(parts = [], selectedPartIds = []) {
  const selected = new Set((selectedPartIds || []).map((id) => String(id)));
  return (parts || []).filter((part) => selected.has(String(part.id)));
}

function makeEvent(note, atMs, durationTicks) {
  return {
    atMs,
    note: clampRoombaNote(note.noteNumber),
    duration: clampPracticalDurationTicks(durationTicks),
    partId: note.partId || '',
  };
}

function suppressNoisyRepeats(events = [], minGapMs) {
  const lastByNote = new Map();
  return events.filter((event) => {
    const key = event.note;
    const lastAt = lastByNote.get(key);
    if (typeof lastAt === 'number' && event.atMs - lastAt < minGapMs) {
      return false;
    }
    lastByNote.set(key, event.atMs);
    return true;
  });
}

export function arrangeRoombaBeeperEvents(parts = [], selectedPartIds = [], mode = 'arranged', options = {}) {
  const selectedParts = selectedPartsById(parts, selectedPartIds).filter((part) => !part.isPercussion);
  const fallbackParts = selectedParts.length ? selectedParts : selectedPartsById(parts, selectedPartIds);
  const notes = fallbackParts
    .flatMap((part) => part.notes || [])
    .sort((a, b) => a.startMs - b.startMs || b.velocity - a.velocity || b.noteNumber - a.noteNumber);

  if (!notes.length) return [];

  const density = clamp(Math.round(options.density || DEFAULT_ARRANGER_DENSITY), 1, 5);
  const monoFallbackTicks = clampPracticalDurationTicks(options.monoFallbackTicks || DEFAULT_FILE_NOTE_TICKS);
  const monoMaxTicks = clampPracticalDurationTicks(options.monoMaxTicks || MAX_FILE_NOTE_TICKS);
  const arpeggioTicks = clampPracticalDurationTicks(options.arpeggioTicks || DEFAULT_ARPEGGIO_NOTE_TICKS);
  const arpeggioLimit = clamp(Math.round(options.arpeggioLimit || DEFAULT_ARPEGGIO_NOTE_LIMIT), 1, 16);
  const groups = groupNotesForArrangement(notes, density >= 4 ? 36 : 24);
  const partCountCap = Math.max(1, Math.min(arpeggioLimit, fallbackParts.length || arpeggioLimit));
  const events = [];
  let lastBassAt = -Infinity;
  let groupIndex = 0;

  groups.forEach((group) => {
    const byPart = new Map();
    group.notes.forEach((note) => {
      const partId = String(note.partId || '');
      if (!partId) return;
      if (!byPart.has(partId)) byPart.set(partId, []);
      byPart.get(partId).push(note);
    });

    if (mode === 'arpeggio') {
      const onePerPart = Array.from(byPart.entries())
        .map(([partId, partNotes]) => {
          const part = fallbackParts.find((entry) => String(entry.id) === partId);
          return {
            part,
            note: chooseBestNote(partNotes, part?.role === 'bass' ? 'bass' : 'melody'),
          };
        })
        .filter((entry) => entry.note)
        .sort((a, b) => {
          const roleRank = { bass: 0, harmony: 1, melody: 2, drums: 3 };
          return (roleRank[a.part?.role] ?? 2) - (roleRank[b.part?.role] ?? 2) || b.note.velocity - a.note.velocity;
        });

      onePerPart.slice(0, partCountCap).forEach((entry, index) => {
        events.push(makeEvent(entry.note, group.startMs + index * roombaTicksToMs(arpeggioTicks), arpeggioTicks));
      });
      return;
    }

    const bassNotes = [];
    const melodyNotes = [];
    const harmonyNotes = [];

    group.notes.forEach((note) => {
      const part = fallbackParts.find((entry) => String(entry.id) === String(note.partId || ''));
      if (part?.role === 'bass') {
        bassNotes.push(note);
      } else if (part?.role === 'harmony') {
        harmonyNotes.push(note);
      } else {
        melodyNotes.push(note);
      }
    });

    const leadNote = chooseBestNote(melodyNotes.length ? melodyNotes : group.notes, 'melody');
    if (leadNote) {
      events.push(makeEvent(leadNote, group.startMs, noteDurationToRoombaTicks(leadNote, monoFallbackTicks, monoMaxTicks)));
    }

    if (mode === 'arranged') {
      const bassSpacingMs = density >= 4 ? 320 : density >= 3 ? 460 : 700;
      const shouldAddBass = bassNotes.length && group.startMs - lastBassAt >= bassSpacingMs;
      if (shouldAddBass) {
        const bassNote = chooseBestNote(bassNotes, 'bass');
        if (bassNote) {
          events.push(makeEvent(bassNote, group.startMs + roombaTicksToMs(arpeggioTicks), Math.max(arpeggioTicks, 6)));
          lastBassAt = group.startMs;
        }
      }

      const shouldAddHarmony = density >= 4 || (density >= 3 && groupIndex % 2 === 0);
      if (shouldAddHarmony && harmonyNotes.length) {
        const harmonyNote = chooseBestNote(harmonyNotes, 'melody');
        if (harmonyNote) {
          events.push(makeEvent(harmonyNote, group.startMs + roombaTicksToMs(arpeggioTicks) * 2, arpeggioTicks));
        }
      }
    }

    groupIndex += 1;
  });

  const repeatGapMs = density >= 4 ? 55 : density >= 3 ? 80 : 120;
  return suppressNoisyRepeats(events, repeatGapMs).sort((a, b) => a.atMs - b.atMs || b.note - a.note);
}

function createChunk(startMs) {
  return {
    startMs,
    notes: [],
    durationMs: 0,
    sourceEndMs: startMs,
  };
}

export function buildRoombaSongChunks(events = []) {
  const chunks = [];
  const sortedEvents = [...events].sort((a, b) => a.atMs - b.atMs || b.note - a.note);
  let chunk = null;
  let cursorMs = 0;

  sortedEvents.forEach((event) => {
    const noteDurationMs = roombaTicksToMs(event.duration);
    const hasOpenChunk = Boolean(chunk && chunk.notes.length > 0);
    const gapAfterCurrentChunk = hasOpenChunk ? event.atMs - cursorMs : 0;
    const shouldStartNewChunk =
      !hasOpenChunk ||
      chunk.notes.length >= ROOMBA_SONG_MAX_NOTES ||
      gapAfterCurrentChunk > FILE_CHUNK_GAP_THRESHOLD_MS;

    if (shouldStartNewChunk) {
      /*
        A new chunk is scheduled at the MIDI event time when there is real
        silence before it. If the incoming event overlaps the previous phrase,
        it starts at the current serialized cursor instead so playback bends
        toward "play the next note" instead of "drop the next note".
      */
      const startMs = Math.max(event.atMs, cursorMs);
      chunk = createChunk(startMs);
      chunks.push(chunk);
      cursorMs = startMs;
    }

    const safeNote = {
      note: clampRoombaNote(event.note),
      duration: clampRoombaDurationTicks(event.duration),
    };

    chunk.notes.push(safeNote);
    chunk.durationMs += noteDurationMs;
    chunk.sourceEndMs = chunk.startMs + chunk.durationMs;
    cursorMs += noteDurationMs;
  });

  return chunks;
}
