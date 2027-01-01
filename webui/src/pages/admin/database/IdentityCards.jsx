// Identity Cards
// Purpose: The individual cards that show and edit one user record.
import { useState } from 'react';
import CardFrame from '../../../ui/CardFrame.jsx';
import { useConfirm } from '../../../ui/Popup/useConfirm.js';
import { SIGNAL_FIELDS, SIGNAL_LABELS, formatDateTime, parseEditableJson, stringifyJson } from './identityDatabaseUtils.js';

export function UserDetailsCard({ user }) {
  return (
    <CardFrame title="User details" bodyClassName="grid gap-0.5 p-0.5 text-sm md:grid-cols-2">
      <div className="surface px-1 py-0.75">
        <p className="text-xs text-slate-400">Canonical user id</p>
        <p className="break-all font-mono text-xs text-lime-300">{user.id}</p>
      </div>
      <div className="surface px-1 py-0.75">
        <p className="text-xs text-slate-400">Primary nickname</p>
        <p className="font-semibold text-slate-100">{user.nickname || 'unknown user'}</p>
      </div>
      <div className="surface px-1 py-0.75">
        <p className="text-xs text-slate-400">Created</p>
        <p>{formatDateTime(user.createdAt)}</p>
      </div>
      <div className="surface px-1 py-0.75">
        <p className="text-xs text-slate-400">Last seen</p>
        <p>{formatDateTime(user.lastSeenAt)}</p>
      </div>
    </CardFrame>
  );
}

function SignalEditor({ user, type, onAdd, onRemove }) {
  const [draft, setDraft] = useState('');
  const values = user?.[SIGNAL_FIELDS[type]] || [];

  const submit = async (event) => {
    event.preventDefault();
    const value = draft.trim();
    if (!value) return;
    await onAdd(type, value);
    setDraft('');
  };

  return (
    <div className="surface space-y-0.5 px-1 py-0.75">
      <p className="text-xs font-semibold text-slate-200">{SIGNAL_LABELS[type]}</p>
      <div className="space-y-0.5">
        {values.length ? values.map((value) => (
          <div key={value} className="surface-muted grid grid-cols-[minmax(0,1fr)_auto] items-center gap-0.5 px-1 py-0.5">
            <span className="min-w-0 break-all font-mono text-[0.7rem] text-slate-200">{value}</span>
            <button type="button" className="button-dark text-xs" onClick={() => onRemove(type, value)}>Remove</button>
          </div>
        )) : <p className="text-xs text-slate-500">No values.</p>}
      </div>
      <form className="grid gap-0.5 md:grid-cols-[minmax(0,1fr)_auto]" onSubmit={submit}>
        <input
          className="field-input text-xs"
          value={draft}
          placeholder={`Add ${SIGNAL_LABELS[type].toLowerCase()}`}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="button-dark text-xs" disabled={!draft.trim()}>Add</button>
      </form>
    </div>
  );
}

export function SignalsCard({ user, onAddSignal, onRemoveSignal }) {
  return (
    <CardFrame title="Identity signals" bodyClassName="grid gap-0.5 p-0.5 text-sm xl:grid-cols-2">
      {Object.keys(SIGNAL_LABELS).map((type) => (
        <SignalEditor key={type} user={user} type={type} onAdd={onAddSignal} onRemove={onRemoveSignal} />
      ))}
    </CardFrame>
  );
}

export function FeatureStateCard({ user, onSaveFeature, onDeleteFeature }) {
  const confirm = useConfirm();
  const namespaces = Object.keys(user?.features || {}).sort();
  const initialNamespace = namespaces[0] || '';
  const [namespace, setNamespace] = useState(initialNamespace);
  const [text, setText] = useState(stringifyJson(initialNamespace ? user.features[initialNamespace] : {}));
  const [error, setError] = useState('');

  const save = async () => {
    const ns = namespace.trim();
    if (!ns) {
      setError('Namespace required.');
      return;
    }
    try {
      const parsed = parseEditableJson(text);
      await onSaveFeature(ns, parsed);
      setError('');
    } catch (err) {
      setError(err.message || 'Invalid JSON.');
    }
  };

  const remove = async () => {
    const ns = namespace.trim();
    if (!ns) return;
    if (!await confirm(`Delete feature state "${ns}" from ${user.id}?`, 'Delete')) return;
    await onDeleteFeature(ns);
    // The selected namespace no longer exists after deletion. Reset the local
    // editor directly instead of mirroring new props through an effect.
    setNamespace('');
    setText('{}');
    setError('');
  };

  return (
    <CardFrame title="Feature state" bodyClassName="space-y-0.5 p-0.5 text-sm">
      <div className="grid gap-0.5 md:grid-cols-[minmax(0,1fr)_auto_auto]">
        <input
          className="field-input text-sm"
          value={namespace}
          placeholder="Namespace"
          list="identity-feature-namespaces"
          onChange={(event) => {
            const next = event.target.value;
            setNamespace(next);
            setText(stringifyJson(user.features?.[next] || {}));
          }}
        />
        <datalist id="identity-feature-namespaces">
          {namespaces.map((entry) => <option key={entry} value={entry} />)}
        </datalist>
        <button type="button" className="button-dark text-xs" onClick={save}>Save</button>
        <button type="button" className="button-dark text-xs" onClick={remove} disabled={!namespace.trim()}>Delete</button>
      </div>
      <textarea
        className="field-input min-h-72 w-full font-mono text-xs"
        value={text}
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
      />
      {error ? <p className="surface text-xs text-red-300">{error}</p> : null}
    </CardFrame>
  );
}

export function RawRecordCard({ user }) {
  return (
    <CardFrame title="Raw record" bodyClassName="p-0.5 text-xs">
      <pre className="surface max-h-144 overflow-auto whitespace-pre-wrap wrap-break-word font-mono text-[0.7rem] text-lime-300">
        {stringifyJson(user)}
      </pre>
    </CardFrame>
  );
}
