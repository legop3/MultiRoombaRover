// Home Assistant Pickers
// Purpose: Lets administrators choose real Home Assistant entities and device buttons inside the configuration form.
// Scope: Choices arrive through the form's liveData; the saved value is always the plain ID.

export function EntityPicker({ id, value, onChange, disabled, readonly, placeholder, registry, options }) {
  const domains = options.domains;
  const entities = (registry.formContext.liveData?.entities || [])
    .filter((entity) => !domains || domains.includes(entity.id.split('.')[0]));
  const selected = entities.find((entity) => entity.id === value);
  const listId = `${id}-choices`;
  return (
    <>
      {/* Typing searches names and IDs; any ID is still accepted while Home Assistant is offline. */}
      <input id={id} type="text" list={listId} autoComplete="off" value={value || ''} disabled={disabled || readonly}
        placeholder={placeholder || 'Search by name or ID'} onChange={(event) => onChange(event.target.value.trim())} />
      <datalist id={listId}>
        {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
      </datalist>
      {value && entities.length ? (
        <span className={`block text-xs ${selected ? 'text-slate-400' : 'text-amber-200'}`}>
          {selected ? selected.name : 'Not found in Home Assistant'}
        </span>
      ) : null}
    </>
  );
}

export function DeviceButtonPicker({ id, value, onChange, disabled, readonly, registry }) {
  const devices = registry.formContext.liveData?.devices || [];
  const known = devices.some((device) => device.triggers.some((trigger) => trigger.key === value));
  return (
    <select id={id} value={value || ''} disabled={disabled || readonly} onChange={(event) => onChange(event.target.value)}>
      <option value="">None</option>
      {/* Zigbee2MQTT only lists a button after its first press, and nothing is
          listed while offline, so a saved choice must always stay selectable. */}
      {value && !known ? <option value={value}>{value.split('/').at(-1)} (not currently listed)</option> : null}
      {devices.map((device) => (
        <optgroup key={device.id} label={device.name}>
          {device.triggers.map((trigger) => <option key={trigger.key} value={trigger.key}>{device.name}: {trigger.label}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
