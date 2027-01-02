// Home Assistant Pickers
// Purpose: Shows real Home Assistant entities and learned buttons inside the configuration form.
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

function describeSignal(signal) {
  try {
    const [type, ...parts] = JSON.parse(signal);
    if (type === 'mqtt') return `MQTT ${parts[0]}: ${[parts[1], parts[2]].filter(Boolean).join(' = ')}`;
    if (type === 'entity') return `${parts[0]}: ${parts[1] || 'any change'}`;
    return `Device button: ${parts.slice(1).filter(Boolean).join(' ')}`;
  } catch {
    return 'No button yet. Remove this item and use Find a button above.';
  }
}

// A learned signal is only shown; a different button is added by pressing it.
export function ButtonSignal({ id, value, registry }) {
  const status = registry.formContext.liveData?.buttons?.[value];
  return (
    <div id={id}>
      <span className="block break-all">{describeSignal(value)}</span>
      {status ? (
        <span className={`block text-xs ${status.error ? 'text-amber-200' : 'text-slate-400'}`}>
          {status.error ? `Not working: ${status.error}`
            : status.lastPressedAt ? `Last pressed at ${new Date(status.lastPressedAt).toLocaleTimeString()}` : 'Not pressed since the server started'}
        </span>
      ) : value ? <span className="block text-xs text-slate-400">Save to start using this button.</span> : null}
    </div>
  );
}
