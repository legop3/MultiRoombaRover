import { useState } from 'react';
import { useSession } from '../../../core/session/SessionContext.jsx';

const protections = {
  speedLimitEnabled: 'Speed limit',
  hardOvercurrentEnabled: 'Hard overcurrent',
  hardBumpEnabled: 'Hard bump',
  cliffEnabled: 'Cliff safety',
  virtualWallEnabled: 'Virtual wall',
};

export default function PrivateRoverSettings({ rover, editable, toggleAccess }) {
  const { setPrivateSafety } = useSession();
  const [changes, setChanges] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Overlay only edited fields so a roster refresh can update untouched settings.
  const safety = { ...rover.private.safety, ...changes };
  const update = (field, value) => setChanges(previous => ({ ...previous, [field]: value }));

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await setPrivateSafety(rover.id, safety);
      setChanges({});
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return <details>
    <summary className="cursor-pointer font-medium">Private rover settings</summary>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span>Access: {rover.private.open ? 'Open' : 'Closed'}</span>
      {editable && <button className="button-dark" onClick={() => toggleAccess(rover.id, rover.private.open)}>
        {rover.private.open ? 'Close access' : 'Open access'}
      </button>}
    </div>
    <form onSubmit={save}>
      <fieldset disabled={!editable || saving} className="grid gap-0.5">
        <legend className="text-slate-400">{editable ? 'Safety settings' : 'Safety settings (read only)'}</legend>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-y-0.5">
          {Object.entries(protections).map(([field, label]) => <label key={field} className="inline-flex items-center gap-1">
          <input type="checkbox" checked={Boolean(safety[field])} onChange={event => update(field, event.target.checked)} />{label}
          </label>)}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <label className="inline-flex items-center gap-1">Maximum wheel speed <input type="number" required min="1" max="500" className="field-input w-16"
          value={safety.speedLimitMaxWheelSpeed ?? 250} onChange={event => update('speedLimitMaxWheelSpeed', event.target.value)} /></label>
        {editable && <button type="submit" className="button-dark" disabled={!Object.keys(changes).length}>
          {saving ? 'Saving…' : 'Save safety settings'}
        </button>}
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
