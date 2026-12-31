// Password Confirmation Dialog
// Purpose: Collects recent password proof for sensitive administrative mutations without storing it in page state longer than necessary.
// Scope: Handles confirmation presentation only; retry ownership remains in AdminApp.
import { useState } from 'react';
import Popup from '../../components/Popup/index.jsx';

export default function PasswordConfirmationDialog({ open, busy, error, onCancel, onConfirm }) {
  const [password, setPassword] = useState('');
  if (!open) return null;

  async function submit(event) {
    event.preventDefault();
    await onConfirm(password);
    setPassword('');
  }

  function cancel() {
    // Clear the credential before closing because this component remains
    // mounted beneath the admin shell and would otherwise retain it in memory.
    setPassword('');
    onCancel();
  }

  return (
    // A request already being checked cannot be cancelled, so closing is disabled while busy.
    <Popup title="Confirm password" size="sm" onClose={busy ? null : cancel} bodyClassName="p-1">
      <form onSubmit={submit}>
        <p className="text-xs text-slate-400">This sensitive action requires recent confirmation of your administrator password.</p>
        <input
          autoFocus
          autoComplete="current-password"
          className="field-input mt-1 w-full"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error ? <p className="mt-0.5 text-xs text-red-300">{error}</p> : null}
        <div className="mt-1 flex justify-end gap-0.5">
          <button type="button" className="button-dark" disabled={busy} onClick={cancel}>Cancel</button>
          <button type="submit" className="button-dark" disabled={busy || !password}>{busy ? 'Confirming…' : 'Confirm'}</button>
        </div>
      </form>
    </Popup>
  );
}
