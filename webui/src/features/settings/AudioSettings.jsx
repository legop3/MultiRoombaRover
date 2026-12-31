// Audio Settings
// Purpose: Volume sliders and main brush ducking.
import useAudioSettings, { clampLevel } from '../../hooks/useAudioSettings.js';
import CardFrame from '../../ui/CardFrame.jsx';
import { RangeSetting, SettingHelp, SettingRow } from './SettingFields.jsx';

const VOLUMES = [
  { key: 'masterVolume', label: 'Master volume' },
  { key: 'alertVolume', label: 'Alert/page sounds' },
  { key: 'roverVolume', label: 'Rover audio' },
  { key: 'roomVolume', label: 'Room audio' },
];

export default function AudioSettings() {
  const audio = useAudioSettings();
  const saveLevel = (key) => (event) => audio.save({ [key]: clampLevel(Number(event.target.value) || 0) });

  return (
    <CardFrame title="Audio" className="col-span-full" bodyClassName="space-y-1 p-1 text-sm">
      {/* Audio sliders are stacked inside the wider card so the value chip, label, and
          slider remain easy to compare while preserving enough drag distance. */}
      {VOLUMES.map(({ key, label }) => (
        <RangeSetting key={key} label={label} value={audio[key]} onChange={saveLevel(key)} />
      ))}
      <SettingRow>
        <span className="font-semibold text-white">Main brush ducking</span>
        <input
          type="checkbox"
          className="h-3.5 w-3.5 accent-emerald-500"
          checked={audio.mainBrushDuckEnabled}
          onChange={(event) => audio.save({ mainBrushDuckEnabled: event.target.checked })}
        />
      </SettingRow>
      <RangeSetting
        label="Main brush duck amount"
        value={audio.mainBrushDuckAmount}
        onChange={saveLevel('mainBrushDuckAmount')}
        disabled={!audio.mainBrushDuckEnabled}
      />
      <SettingHelp>Lowers rover audio only while the main brush is running.</SettingHelp>
    </CardFrame>
  );
}
