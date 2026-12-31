// MIDI File Playback Hook
// Purpose: Loads a MIDI file, arranges the chosen parts for the beeper, and paces the resulting songs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BEEPER_READY_GUARD_MS,
  DEFAULT_ARPEGGIO_NOTE_LIMIT,
  DEFAULT_ARPEGGIO_NOTE_TICKS,
  DEFAULT_ARRANGER_DENSITY,
  DEFAULT_FILE_NOTE_TICKS,
  MAX_FILE_NOTE_TICKS,
} from './constants.js';
import { getNow } from './roombaNotes.js';
import { arrangeRoombaBeeperEvents, buildRoombaSongChunks } from './songArranger.js';
import { getDefaultSelectedPartIds, getPresetPartIds } from './playableParts.js';
import { parseMidiFile } from './midiFile.js';

export default function useMidiFilePlayback({ roverId, beeper, onStart }) {
  const { resetStats, sendChunk, setMessage } = beeper;
  const [selectedFileName, setSelectedFileName] = useState('');
  const [parsedMidi, setParsedMidi] = useState(null);
  const [selectedPartIds, setSelectedPartIds] = useState([]);
  const [playbackMode, setPlaybackMode] = useState('arranged');
  const [monoMaxTicks, setMonoMaxTicks] = useState(MAX_FILE_NOTE_TICKS);
  const [arpeggioNoteTicks, setArpeggioNoteTicks] = useState(DEFAULT_ARPEGGIO_NOTE_TICKS);
  const [arpeggioNoteLimit, setArpeggioNoteLimit] = useState(DEFAULT_ARPEGGIO_NOTE_LIMIT);
  const [arrangerDensity, setArrangerDensity] = useState(DEFAULT_ARRANGER_DENSITY);
  const [playbackState, setPlaybackState] = useState('idle');

  const playbackRunRef = useRef(0);
  const playbackTimersRef = useRef([]);
  const playbackCursorMsRef = useRef(0);
  const playbackStartedAtRef = useRef(0);
  const playbackConfigRef = useRef(null);

  const playableParts = useMemo(() => parsedMidi?.parts || [], [parsedMidi]);

  const beeperOptions = useMemo(
    () => ({
      monoFallbackTicks: DEFAULT_FILE_NOTE_TICKS,
      monoMaxTicks,
      arpeggioTicks: arpeggioNoteTicks,
      arpeggioLimit: arpeggioNoteLimit,
      density: arrangerDensity,
    }),
    [arpeggioNoteLimit, arpeggioNoteTicks, arrangerDensity, monoMaxTicks],
  );

  const beeperEvents = useMemo(() => {
    if (!playableParts.length || !selectedPartIds.length) return [];
    return arrangeRoombaBeeperEvents(playableParts, selectedPartIds, playbackMode, beeperOptions);
  }, [beeperOptions, playableParts, playbackMode, selectedPartIds]);

  const songChunks = useMemo(() => buildRoombaSongChunks(beeperEvents), [beeperEvents]);

  useEffect(() => {
    /*
      File playback has to let settings change while a song is playing. React
      callbacks created at play-start would otherwise close over stale mode and
      channel values, so the scheduler reads the latest normalized config from a
      ref each time it reaches a chunk boundary.
    */
    playbackConfigRef.current = {
      playableParts,
      selectedPartIds,
      playbackMode,
      beeperOptions,
    };
  }, [beeperOptions, playableParts, playbackMode, selectedPartIds]);

  const clearPlaybackTimers = useCallback(() => {
    playbackTimersRef.current.forEach((timer) => clearTimeout(timer));
    playbackTimersRef.current = [];
  }, []);

  const applyPartPreset = useCallback(
    (preset) => {
      setSelectedPartIds(getPresetPartIds(playableParts, preset));
    },
    [playableParts],
  );

  const togglePart = useCallback((partId) => {
    const normalized = String(partId || '');
    if (!normalized) return;

    setSelectedPartIds((current) => {
      const currentSet = new Set(current.map((entry) => String(entry)));
      if (currentSet.has(normalized)) {
        currentSet.delete(normalized);
      } else {
        currentSet.add(normalized);
      }
      return Array.from(currentSet).sort();
    });
  }, []);

  const stopPlayback = useCallback(() => {
    /*
      Stopping playback cannot stop a note that the Roomba is already beeping.
      It only cancels future browser timers and lets the local busy clock expire
      naturally, which matches the beeper's real "no interruption" behavior.
    */
    playbackRunRef.current += 1;
    clearPlaybackTimers();
    setPlaybackState('idle');
  }, [clearPlaybackTimers]);

  const buildNextPlaybackChunk = useCallback(() => {
    const config = playbackConfigRef.current || {};
    const parts = Array.isArray(config.playableParts) ? config.playableParts : [];
    const partIds = Array.isArray(config.selectedPartIds) ? config.selectedPartIds : [];
    if (!parts.length || partIds.length === 0) return null;

    const events = arrangeRoombaBeeperEvents(parts, partIds, config.playbackMode, config.beeperOptions)
      .filter((event) => event.atMs >= playbackCursorMsRef.current - 0.5);
    const chunks = buildRoombaSongChunks(events);
    return chunks[0] || null;
  }, []);

  const changeFile = async (event) => {
    const file = event.target.files?.[0] || null;
    stopPlayback();
    setMessage('');
    setParsedMidi(null);
    setSelectedFileName(file?.name || '');
    setSelectedPartIds([]);

    if (!file) return;

    try {
      const nextMidi = await parseMidiFile(file);
      setParsedMidi(nextMidi);
      const defaultParts = getDefaultSelectedPartIds(nextMidi.parts);
      setSelectedPartIds(defaultParts);
      setMessage(nextMidi.parts?.length ? 'Midi file loaded.' : 'Midi file loaded, but no playable parts were found.');
    } catch (err) {
      setMessage(err?.message || 'Failed to parse Midi file.');
      setSelectedFileName('');
    }
  };

  const play = () => {
    if (!songChunks.length) {
      setMessage('Choose at least one playable part first.');
      return;
    }
    if (!roverId) {
      setMessage('Take control of your rover first.');
      return;
    }

    stopPlayback();
    onStart();
    resetStats();
    setMessage('');
    setPlaybackState('playing');

    const runId = playbackRunRef.current + 1;
    playbackRunRef.current = runId;
    playbackStartedAtRef.current = getNow();
    playbackCursorMsRef.current = songChunks[0]?.startMs || 0;

    const scheduleNextChunk = (delayMs = 0) => {
      if (playbackRunRef.current !== runId) return;
      const timer = setTimeout(() => {
        if (playbackRunRef.current !== runId) return;
        const chunk = buildNextPlaybackChunk();
        if (!chunk) {
          setPlaybackState('idle');
          setMessage(`Playback finished in ${Math.round((getNow() - playbackStartedAtRef.current) / 1000)}s.`);
          return;
        }

        const sourceGapMs = Math.max(0, chunk.startMs - playbackCursorMsRef.current);
        if (sourceGapMs > 0) {
          /*
            Real rests are handled as source-time cursor advances. The follow-up
            timer recomputes the next chunk from the latest channel/mode
            settings instead of committing to a chunk before the silence has
            elapsed.
          */
          playbackCursorMsRef.current = chunk.startMs;
          scheduleNextChunk(sourceGapMs);
          return;
        }

        sendChunk(chunk);
        playbackCursorMsRef.current = Math.max(playbackCursorMsRef.current + 0.5, Number(chunk.sourceEndMs) || playbackCursorMsRef.current);
        scheduleNextChunk((Number(chunk.durationMs) || 0) + BEEPER_READY_GUARD_MS);
      }, Math.max(0, delayMs));
      playbackTimersRef.current.push(timer);
    };

    /*
      Chunks are scheduled one boundary at a time. Each boundary rebuilds the
      next phrase from the latest selected channels and playback settings, so
      changes made while the current Roomba song is playing affect the next
      song command without trying to interrupt the one already in the beeper.
    */
    scheduleNextChunk(0);
  };

  useEffect(
    () => () => {
      /*
        The user-facing stop handler updates React state, but unmount cleanup
        should only tear down external work. Incrementing the run id cancels any
        late timer callback without asking React to render a card that is going
        away.
      */
      playbackRunRef.current += 1;
      clearPlaybackTimers();
    },
    [clearPlaybackTimers],
  );

  return {
    applyPartPreset,
    arpeggioNoteLimit,
    arpeggioNoteTicks,
    arrangerDensity,
    beeperEvents,
    changeFile,
    monoMaxTicks,
    playFile: play,
    playableParts,
    playbackMode,
    playbackState,
    selectedFileName,
    selectedPartIds,
    setArpeggioNoteLimit,
    setArpeggioNoteTicks,
    setArrangerDensity,
    setMonoMaxTicks,
    setPlaybackMode,
    stopPlayback,
    togglePart,
  };
}
