// Administrator Accounts
// Purpose: Provides lockdown administrators with explicit account creation, editing, password replacement, and deletion controls.
// Scope: Never receives or displays password hashes; final-lockdown safety is enforced by the server.
import { useEffect, useState } from 'react';
import CardFrame from '../../../ui/CardFrame.jsx';
import { createAdministrator, deleteAdministrator, updateAdministrator } from '../api.js';

const EMPTY_DRAFT = { username: '', discordId: '', role: 'admin', password: '' };

// Runs one account change behind the password prompt and reports its outcome.
function useAccountAction(runSensitive, onSnapshot) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function perform(work) {
    setBusy(true);
    setError('');
    try {
      const response = await runSensitive(work);
      onSnapshot(response.snapshot);
      return true;
    } catch (actionError) {
      setError(actionError.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, perform };
}

function AccountFields({ draft, setDraft, passwordLabel }) {
  const field = (key) => ({
    className: 'field-input',
    value: draft[key],
    onChange: (event) => setDraft({ ...draft, [key]: event.target.value }),
  });
  return (
    <>
      <input {...field('username')} placeholder="Username" />
      <input {...field('discordId')} placeholder="Discord id (optional)" />
      <select {...field('role')}>
        <option value="admin">Administrator</option>
        <option value="lockdown">Lockdown administrator</option>
      </select>
      <input {...field('password')} type="password" autoComplete="new-password" placeholder={passwordLabel} />
    </>
  );
}

function AdministratorRow({ administrator, socket, runSensitive, onSnapshot }) {
  const { id, username, discordId, role } = administrator;
  const [draft, setDraft] = useState({ username, discordId, role, password: '' });
  const { busy, error, perform } = useAccountAction(runSensitive, onSnapshot);

  useEffect(() => {
    setDraft({ username, discordId, role, password: '' });
  }, [administrator, username, discordId, role]);

  return (
    <div className="surface space-y-0.5 p-0.5">
      <div className="grid gap-0.5 md:grid-cols-4">
        <AccountFields draft={draft} setDraft={setDraft} passwordLabel="New password (optional)" />
      </div>
      {error ? <p className="text-xs text-red-300">{error}</p> : null}
      <div className="flex justify-end gap-0.5">
        <button type="button" className="button-danger text-xs" disabled={busy} onClick={() => perform(() => deleteAdministrator(socket, id))}>Delete</button>
        <button type="button" className="button-dark text-xs" disabled={busy} onClick={() => perform(() => updateAdministrator(socket, { id, ...draft }))}>Save account</button>
      </div>
    </div>
  );
}

export default function AdministratorAccounts({ administrators, socket, runSensitive, onSnapshot }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const { busy, error, perform } = useAccountAction(runSensitive, onSnapshot);

  async function create(event) {
    event.preventDefault();
    if (await perform(() => createAdministrator(socket, draft))) setDraft(EMPTY_DRAFT);
  }

  return (
    <CardFrame title="Administrator accounts" meta={administrators.length} bodyClassName="space-y-0.5 p-0.5 text-sm">
      <form className="surface grid gap-0.5 p-0.5 md:grid-cols-4" onSubmit={create}>
        <AccountFields draft={draft} setDraft={setDraft} passwordLabel="Password" />
        {error ? <p className="text-xs text-red-300 md:col-span-3">{error}</p> : <span className="md:col-span-3" />}
        <button className="button-dark" type="submit" disabled={busy || !draft.username || !draft.password}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
      {(administrators || []).map((administrator) => (
        <AdministratorRow key={administrator.id} administrator={administrator} socket={socket} runSensitive={runSensitive} onSnapshot={onSnapshot} />
      ))}
    </CardFrame>
  );
}
