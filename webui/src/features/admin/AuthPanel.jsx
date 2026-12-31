// Auth Panel
// Purpose: Defines the Auth Panel module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useState } from 'react';
import { useSessionActions, useSessionSelector } from '../../core/session/SessionContext.jsx';
import CardFrame from '../../ui/CardFrame.jsx';

export function AdminSignOut() {
  const { logout } = useSessionActions();
  return <button type="button" className="button-dark" onClick={() => logout().catch((err) => alert(err.message))}>Sign out</button>;
}

export default function AuthPanel() {
  const role = useSessionSelector((state) => state.session?.role);
  const { login } = useSessionActions();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleLogin(event) {
    event.preventDefault();
    setLoading(true);
    try {
      await login(username, password, remember);
      setRemember(false);
      setUsername('');
      setPassword('');
    } catch (err) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <CardFrame title="Admin login" bodyClassName="space-y-0.5 text-base">
      <form className="flex flex-col gap-0.5" onSubmit={handleLogin}>
        <input
          className="field-input"
          placeholder="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <input
          className="field-input"
          placeholder="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          Remember me for 30 days
        </label>
        <button type="submit" disabled={loading} className="button-dark w-full disabled:opacity-50">
          {loading ? 'Logging in…' : 'Login'}
        </button>
      </form>
      {(role === 'admin' || role === 'lockdown') && <AdminSignOut />}
      {/* <div className="flex gap-0.5 text-sm">
        <button type="button" onClick={() => setRole('user')} className="flex-1 button-dark">
          Driver
        </button>
        <button type="button" onClick={() => setRole('spectator')} className="flex-1 button-dark">
          Spectator
        </button>
      </div> */}
    </CardFrame>
  );
}
