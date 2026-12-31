// Live Input Section
// Purpose: Enable Web MIDI, pick a device, and switch live playing on or off.
import { fieldClass } from '../constants.js';
import { DEFAULT_LIVE_NOTE_TICKS, LIVE_DEVICE_EMPTY_VALUE } from './constants.js';
import { clampRoombaDurationTicks } from './midiBeeperUtils.js';

export default function LiveInputSection({ roverId, live }) {
  const {
    liveEnabled,
    liveNoteTicks,
    midiAccessState,
    midiInputs,
    midiSupported,
    requestMidiAccess,
    selectedInput,
    selectedInputId,
    setLiveNoteTicks,
    setSelectedInputId,
    toggleLive,
  } = live;

  return (
    <section className="surface h-full">
      <div className="grid h-full gap-0.5 grid-rows-[auto_auto_auto_1fr]">
        <p className="text-sm text-slate-200 text-center">Live input</p>
        <div className="flex justify-center">
          <button
            type="button"
            className="button-dark text-sm"
            disabled={!midiSupported || midiAccessState === 'requesting'}
            onClick={requestMidiAccess}
          >
            {midiAccessState === 'ready' ? 'Refresh devices' : 'Enable Midi'}
          </button>
        </div>

        <label className="mx-auto grid w-full max-w-sm gap-0.5 text-xs text-slate-300 text-center">
          <span>Input device</span>
          <select
            className={fieldClass}
            value={selectedInputId}
            disabled={midiAccessState !== 'ready' || liveEnabled}
            onChange={(event) => setSelectedInputId(event.target.value)}
          >
            {midiInputs.length ? null : <option value={LIVE_DEVICE_EMPTY_VALUE}>No devices</option>}
            {midiInputs.map((input) => (
              <option key={input.id} value={input.id}>
                {input.name}
              </option>
            ))}
          </select>
        </label>

        <label className="mx-auto grid w-full max-w-sm gap-0.5 text-xs text-slate-300 text-center">
          <span>Live note length</span>
          <input
            className={fieldClass}
            type="number"
            min="1"
            max="32"
            value={liveNoteTicks}
            onChange={(event) => setLiveNoteTicks(clampRoombaDurationTicks(Number(event.target.value) || DEFAULT_LIVE_NOTE_TICKS))}
          />
        </label>

        <label className="surface-muted mx-auto flex w-full max-w-sm items-center justify-center gap-0.5 px-0.5 py-0.5 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={liveEnabled}
            disabled={!roverId || midiAccessState !== 'ready' || !selectedInput}
            onChange={(event) => toggleLive(event.target.checked)}
          />
          <span>Live beeper input</span>
        </label>
      </div>
    </section>
  );
}
