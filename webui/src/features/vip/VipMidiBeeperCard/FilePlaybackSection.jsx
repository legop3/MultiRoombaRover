// File Playback Section
// Purpose: Pick a MIDI file, choose its parts and arrangement, and start or stop playback.
import { fieldClass } from '../constants.js';
import {
  DEFAULT_ARPEGGIO_NOTE_LIMIT,
  DEFAULT_ARPEGGIO_NOTE_TICKS,
  DEFAULT_ARRANGER_DENSITY,
  MAX_FILE_NOTE_TICKS,
  PLAYBACK_MODES,
  PRACTICAL_MIN_NOTE_TICKS,
} from './constants.js';
import { clampRoombaDurationTicks } from './midiBeeperUtils.js';

const PART_PRESETS = [
  { id: 'default', label: 'Default' },
  { id: 'melody', label: 'Melody' },
  { id: 'bass', label: 'Bass' },
  { id: 'all-pitched', label: 'Pitched' },
];

function noteTicks(value, fallback) {
  return Math.max(PRACTICAL_MIN_NOTE_TICKS, clampRoombaDurationTicks(value || fallback));
}

function clampWhole(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function NumberField({ label, min, max, value, onChange }) {
  return (
    <label className="grid gap-0.5">
      <span>{label}</span>
      <input
        className={fieldClass}
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

export default function FilePlaybackSection({ roverId, playback }) {
  const {
    applyPartPreset,
    arpeggioNoteLimit,
    arpeggioNoteTicks,
    arrangerDensity,
    beeperEvents,
    changeFile,
    monoMaxTicks,
    playFile,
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
  } = playback;
  const selectedPartSet = new Set(selectedPartIds.map(String));

  return (
    <section className="surface h-full">
      <div className="grid h-full gap-0.5 content-start">
        <p className="text-sm text-slate-200 text-center">File playback</p>
        <label className="mx-auto grid w-full max-w-sm gap-0.5 text-xs text-slate-300 text-center">
          <span>Midi file</span>
          <input
            className={`${fieldClass} text-center`}
            type="file"
            accept=".mid,.midi,audio/midi,audio/x-midi"
            disabled={playbackState === 'playing'}
            onChange={changeFile}
          />
        </label>

        <div className="mx-auto grid w-full max-w-sm gap-0.5 text-xs text-slate-300 text-center">
          <span>Parts</span>
          <div className="grid grid-cols-4 gap-0.5">
            {PART_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="button-dark text-xs"
                disabled={!playableParts.length}
                onClick={() => applyPartPreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          {playableParts.length ? (
            <div className="max-h-36 overflow-y-auto rounded-md border border-neutral-700/70 bg-neutral-900/60 p-0.5">
              <div className="grid gap-0.5">
                {playableParts.map((part) => {
                  const checked = selectedPartSet.has(String(part.id));
                  return (
                    <label
                      key={part.id}
                      className={`surface-muted flex items-center justify-between gap-0.5 px-0.5 py-0.5 ${
                        checked ? 'text-emerald-200' : 'text-slate-400'
                      }`}
                      title={part.sourceLabel || part.label}
                    >
                      <span className="flex min-w-0 items-center gap-0.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePart(part.id)}
                        />
                        <span className="truncate text-left">{part.label}</span>
                      </span>
                      <span className="shrink-0 text-[0.65rem] text-slate-400">
                        {part.isPercussion ? 'drums' : `${part.noteCount} notes`}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="surface-muted text-xs text-slate-500">No playable parts</div>
          )}
          <button type="button" className="button-dark mx-auto text-xs" disabled={!playableParts.length} onClick={() => applyPartPreset('none')}>
            Clear parts
          </button>
        </div>

        <label className="mx-auto grid w-full max-w-sm gap-0.5 text-xs text-slate-300 text-center">
          <span>Playback mode</span>
          <select
            className={fieldClass}
            value={playbackMode}
            onChange={(event) => setPlaybackMode(event.target.value)}
          >
            {PLAYBACK_MODES.map((mode) => (
              <option key={mode.id} value={mode.id}>
                {mode.label}
              </option>
            ))}
          </select>
        </label>

        <div className="mx-auto grid w-full max-w-sm gap-0.5 text-xs text-slate-300 text-center">
          <span>Playback shape</span>
          <div className="grid grid-cols-2 gap-0.5 @sm:grid-cols-4">
            <NumberField
              label="Max note"
              min={PRACTICAL_MIN_NOTE_TICKS}
              max={96}
              value={monoMaxTicks}
              onChange={(value) => setMonoMaxTicks(noteTicks(value, MAX_FILE_NOTE_TICKS))}
            />
            <NumberField
              label="Arp note"
              min={PRACTICAL_MIN_NOTE_TICKS}
              max={32}
              value={arpeggioNoteTicks}
              onChange={(value) => setArpeggioNoteTicks(noteTicks(value, DEFAULT_ARPEGGIO_NOTE_TICKS))}
            />
            <NumberField
              label="Arp parts"
              min={1}
              max={16}
              value={arpeggioNoteLimit}
              onChange={(value) => setArpeggioNoteLimit(clampWhole(value || DEFAULT_ARPEGGIO_NOTE_LIMIT, 1, 16))}
            />
            <NumberField
              label="Density"
              min={1}
              max={5}
              value={arrangerDensity}
              onChange={(value) => setArrangerDensity(clampWhole(value || DEFAULT_ARRANGER_DENSITY, 1, 5))}
            />
          </div>
        </div>

        <div className="mx-auto w-full max-w-sm text-center">
          {selectedFileName ? (
            <div className="surface-muted text-xs text-slate-300">{selectedFileName}</div>
          ) : (
            <div className="surface-muted text-xs text-slate-500">No Midi file selected</div>
          )}
        </div>

        <div className="flex justify-center gap-0.5">
          <button
            type="button"
            className="button-dark text-sm"
            disabled={!roverId || !beeperEvents.length || playbackState === 'playing'}
            onClick={playFile}
          >
            Play file
          </button>
          <button
            type="button"
            className="button-danger text-sm"
            disabled={playbackState !== 'playing'}
            onClick={stopPlayback}
          >
            Stop
          </button>
        </div>
      </div>
    </section>
  );
}
