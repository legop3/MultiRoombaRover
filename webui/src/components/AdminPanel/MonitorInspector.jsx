import { useState } from 'react';

// Render just the selected diagnostic. Model transcripts and raw payloads can
// be large and change with every monitor update.
export default function MonitorInspector({ views }) {
  const [selection, setSelection] = useState('');
  const active = Object.hasOwn(views, selection) ? selection : Object.keys(views)[0];
  const content = views[active]();
  return <div className="grid min-w-0 gap-0.5">
    <label className="flex flex-wrap items-center gap-0.5">Inspect
      <select className="field-input" value={active} onChange={event => setSelection(event.target.value)}>
        {Object.keys(views).map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    <div className="max-h-72 overflow-auto">
      {typeof content === 'string' ? <pre className="whitespace-pre-wrap break-words">{content || 'No data received.'}</pre> : content}
    </div>
  </div>;
}
