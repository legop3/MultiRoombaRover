// MIDI Live Input Hook
// Purpose: Connects a MIDI keyboard through Web MIDI and forwards its notes to the beeper.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_LIVE_NOTE_TICKS, LIVE_DEVICE_EMPTY_VALUE } from './constants.js';

const midiSupported = typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

export default function useMidiLiveInput(beeper) {
  const { resetStats, sendNote, setMessage } = beeper;
  const [liveNoteTicks, setLiveNoteTicks] = useState(DEFAULT_LIVE_NOTE_TICKS);
  const [midiAccessState, setMidiAccessState] = useState('idle');
  const [midiInputs, setMidiInputs] = useState([]);
  const [selectedInputId, setSelectedInputId] = useState(LIVE_DEVICE_EMPTY_VALUE);
  const [liveEnabled, setLiveEnabled] = useState(false);

  const midiAccessRef = useRef(null);
  const activeInputRef = useRef(null);

  const selectedInput = useMemo(
    () => midiInputs.find((input) => input.id === selectedInputId) || null,
    [midiInputs, selectedInputId],
  );

  const refreshMidiInputs = useCallback((access) => {
    const inputs = Array.from(access?.inputs?.values?.() || []).map((input) => ({
      id: input.id,
      name: input.name || input.manufacturer || 'Midi input',
      state: input.state || 'connected',
    }));
    setMidiInputs(inputs);
    setSelectedInputId((current) => {
      if (current && inputs.some((input) => input.id === current)) return current;
      return inputs[0]?.id || LIVE_DEVICE_EMPTY_VALUE;
    });
  }, []);

  const requestMidiAccess = useCallback(async () => {
    if (!midiSupported) {
      setMidiAccessState('unsupported');
      setMessage('This browser does not support live Midi input.');
      return;
    }

    try {
      setMidiAccessState('requesting');
      const access = await navigator.requestMIDIAccess({ sysex: false });
      midiAccessRef.current = access;
      refreshMidiInputs(access);
      access.onstatechange = () => refreshMidiInputs(access);
      setMidiAccessState('ready');
      setMessage('Live Midi input ready.');
    } catch (err) {
      setMidiAccessState('error');
      setMessage(err?.message || 'Midi access was denied.');
    }
  }, [refreshMidiInputs, setMessage]);

  useEffect(() => {
    if (!liveEnabled || !selectedInput || !midiAccessRef.current) {
      if (activeInputRef.current) {
        activeInputRef.current.onmidimessage = null;
        activeInputRef.current = null;
      }
      return undefined;
    }

    const input = midiAccessRef.current.inputs.get(selectedInput.id);
    if (!input) return undefined;

    const handleMidiMessage = (event) => {
      const [status, noteNumber, velocity] = Array.from(event.data || []);
      const command = status & 0xf0;
      const isNoteOn = command === 0x90 && velocity > 0;
      if (!isNoteOn) return;

      /*
        Live note-off messages cannot stop the Roomba beeper, so live mode uses
        fixed short notes. Users can tune that length instead of expecting MIDI
        keyboard release timing to behave like a synthesizer.
      */
      if (sendNote(noteNumber, liveNoteTicks)) setMessage('Live note sent.');
    };

    if (activeInputRef.current && activeInputRef.current !== input) {
      activeInputRef.current.onmidimessage = null;
    }
    input.onmidimessage = handleMidiMessage;
    activeInputRef.current = input;

    return () => {
      if (input.onmidimessage === handleMidiMessage) {
        input.onmidimessage = null;
      }
    };
  }, [liveEnabled, liveNoteTicks, selectedInput, sendNote, setMessage]);

  useEffect(
    () => () => {
      if (activeInputRef.current) activeInputRef.current.onmidimessage = null;
      if (midiAccessRef.current) midiAccessRef.current.onstatechange = null;
    },
    [],
  );

  const toggleLive = (enabled) => {
    setLiveEnabled(enabled);
    resetStats();
    setMessage(enabled ? 'Live Midi input enabled.' : 'Live Midi input disabled.');
  };

  return {
    liveEnabled,
    liveNoteTicks,
    midiAccessState,
    midiInputs,
    midiSupported,
    requestMidiAccess,
    selectedInput,
    selectedInputId,
    setLiveEnabled,
    setLiveNoteTicks,
    setSelectedInputId,
    toggleLive,
  };
}
