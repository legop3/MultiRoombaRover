// Searchable list of known users.
import CardFrame from '../../../ui/CardFrame.jsx';
import { maskValue } from './identityDatabaseUtils.js';

export default function UserListCard({ users, truncated, selectedUserId, query, lockdown, loading, onQuery, onRefresh, onSearch, onSelect }) {
  const actions = (
    <button type="button" className="button-dark text-xs" onClick={() => onRefresh()} disabled={loading}>
      {loading ? 'Loading' : 'Refresh'}
    </button>
  );

  return (
    <CardFrame title="Users" meta={truncated ? `${users.length}+` : users.length} actions={actions} bodyClassName="flex min-h-0 flex-col gap-0.5 p-0.5 text-sm">
      <form className="grid gap-0.5 grid-cols-[minmax(0,1fr)_auto]" onSubmit={onSearch}>
        <input
          className="field-input text-sm"
          type="search"
          placeholder={lockdown ? "Search users, keys, fingerprints, IPs" : "Search by nickname or user ID"}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
        <button type="submit" className="button-dark text-xs" disabled={loading}>Search</button>
      </form>
      {truncated ? (
        <p className="surface-muted px-1 py-0.5 text-xs text-slate-400">
          Showing the first 100 matches. Narrow the search to find older users.
        </p>
      ) : null}
      <div className="min-h-72 flex-1 overflow-y-auto">
        {users.length ? users.map((user) => (
          <button
            key={user.id}
            type="button"
            className={`surface mb-0.5 grid w-full grid-cols-[minmax(0,1fr)_auto] gap-0.5 px-1 py-0.75 text-left text-xs ${selectedUserId === user.id ? 'border border-sky-400/70' : ''}`}
            onClick={() => onSelect(user.id)}
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-slate-100">{user.nickname || 'unknown user'}</span>
              <span className="block truncate font-mono text-[0.68rem] text-slate-400">{user.id}</span>
              {lockdown && <span className="block truncate text-[0.68rem] text-slate-400">{maskValue(user.cookieUserIds?.[0])} / {maskValue(user.fingerprintIds?.[0])}</span>}
            </span>

          </button>
        )) : (
          <p className="surface p-1 text-center text-xs text-slate-400">No users match this view.</p>
        )}
      </div>
    </CardFrame>
  );
}
