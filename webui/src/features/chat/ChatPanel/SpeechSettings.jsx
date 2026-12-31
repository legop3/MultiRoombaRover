// Speech Settings
// Purpose: Renders the options each text-to-speech engine advertises.

export default function SpeechSettings({ catalog, provider, options, selectProvider, setOption }) {
  return (
    <div className="chat-speech-settings">
      <label>
        Engine
        <select className="field-input" value={provider.id} onChange={(event) => selectProvider(event.target.value)}>
          {catalog.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {provider.options?.map((definition) => {
        const field = { ...definition, ...definition.byVoice?.[options.voice] };
        if (field.hidden) return null;
        const value = options[field.id];
        let control;
        if (field.type === 'boolean') {
          control = <input type="checkbox" checked={value === true}
            onChange={(event) => setOption(field.id, event.target.checked)} />;
        } else if (field.type === 'number') {
          control = <input key={`${field.min}:${field.max}`} className="field-input" type="number"
            min={field.min} max={field.max} step={field.step} defaultValue={value ?? ''}
            placeholder={field.default == null ? 'Voice default' : String(field.default)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            onBlur={(event) => {
              const input = event.currentTarget;
              const number = input.valueAsNumber;
              const next = Number.isFinite(number)
                ? Math.min(field.max, Math.max(field.min, number))
                : field.default;
              input.value = next ?? '';
              if (next !== value) setOption(field.id, next);
            }} />;
        } else {
          const selected = field.values?.includes(value) ? value : field.default;
          control = <select className="field-input" value={selected}
            onChange={(event) => setOption(field.id, event.target.value)}>
            {field.values?.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
          </select>;
        }
        return (
          <label key={`${provider.id}:${field.id}`}
            className={field.type === 'boolean' ? 'chat-speech-toggle' : undefined} title={field.help}>
            {field.label}
            {control}
          </label>
        );
      })}
    </div>
  );
}
