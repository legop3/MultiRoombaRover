import { PermissionChoices, AccessRequests } from './UserAccessPanel.jsx';
// Identity Database Panel
// Purpose: Implements the lockdown admin identity database editor UI inside the centralized administration application.
// Scope: Keeps list, detail, signal, status, feature-state, and raw JSON editing local to this feature.
import { useEffect, useState } from 'react';
import CardFrame from '../components/CardFrame/index.jsx';
import { useConfirm } from '../components/Popup/useConfirm.js';
import Tabs, { Tab, TabList, TabPanel, TabPanels } from '../components/Tabs/index.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import {
  addSignal,
  deleteFeatureState,
  getUser,
  emitIdentityAdmin,
  removeSignal,
  updateFeatureState,
} from './identityDatabaseApi.js';
import {
  SIGNAL_FIELDS,
  SIGNAL_LABELS,
  formatDateTime,
  maskValue,
  parseEditableJson,
  stringifyJson,
} from './identityDatabaseUtils.js';

function UserListCard({ users, truncated, selectedUserId, query, lockdown, loading, onQuery, onRefresh, onSearch, onSelect }) {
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

function UserDetailsCard({ user }) {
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

function SignalsCard({ user, onAddSignal, onRemoveSignal }) {
  return (
    <CardFrame title="Identity signals" bodyClassName="grid gap-0.5 p-0.5 text-sm xl:grid-cols-2">
      {Object.keys(SIGNAL_LABELS).map((type) => (
        <SignalEditor key={type} user={user} type={type} onAdd={onAddSignal} onRemove={onRemoveSignal} />
      ))}
    </CardFrame>
  );
}

function FeatureStateCard({ user, onSaveFeature, onDeleteFeature }) {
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

function RawRecordCard({ user }) {
  return (
    <CardFrame title="Raw record" bodyClassName="p-0.5 text-xs">
      <pre className="surface max-h-144 overflow-auto whitespace-pre-wrap wrap-break-word font-mono text-[0.7rem] text-lime-300">
        {stringifyJson(user)}
      </pre>
    </CardFrame>
  );
}

export default function IdentityDatabasePanel({ lockdown }) {
  const confirm = useConfirm();
  const socket = useSocket();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [view, setView] = useState('users');
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    socket.on('access:changed', refresh);
    socket.on('connect', refresh);
    return () => { socket.off('access:changed', refresh); socket.off('connect', refresh); };
  }, [socket]);
  useEffect(() => {
    let current = true;
    emitIdentityAdmin(socket, 'access:admin', { query: search, userId: selectedId }).then(result => {
      if (current) setData({ ...result, selectedId });
    }).catch(error => { if (current) setMessage(error.message); });
    if (lockdown && selectedId) getUser(socket, selectedId).then(result => {
      if (current) setSelectedUser(result.user);
    }).catch(error => { if (current) setMessage(error.message); });
    return () => { current = false; };
  }, [socket, search, selectedId, lockdown, revision]);

  async function runMutation(operation, successMessage) {
    setSaving(true);
    try {
      await operation(selectedId);
      setRevision(n => n + 1);
      setMessage(successMessage);
    } catch (error) { setMessage(error.message); }
    finally { setSaving(false); }
  }
  const change = (event, payload) => runMutation(() => emitIdentityAdmin(socket, event, payload), '');
  const handleAddSignal = (type, value) =>
    runMutation((userId) => addSignal(socket, userId, type, value), 'Signal added.');
  const handleRemoveSignal = (type, value) =>
    runMutation((userId) => removeSignal(socket, userId, type, value), 'Signal removed.');
  const handleSaveFeature = (namespace, value) =>
    runMutation((userId) => updateFeatureState(socket, userId, namespace, value), 'Feature state saved.');
  const handleDeleteFeature = (namespace) =>
    runMutation((userId) => deleteFeatureState(socket, userId, namespace), 'Feature state deleted.');

  const selected = selectedId && data?.selectedId === selectedId;
  return <Tabs currentTab={view} onTabChange={setView}>
    <TabList><Tab id="users">Users</Tab><Tab id="requests">Requests{data?.requests.length ? ` (${data.requests.length})` : ''}</Tab><Tab id="defaults">Default Permissions</Tab></TabList>
    {message && <CardFrame title="Status" bodyClassName="p-1 text-sm"><p role="status">{message}</p></CardFrame>}
    <TabPanels>
      <TabPanel id="users"><div className="grid min-h-0 gap-0.5 lg:grid-cols-[minmax(16rem,24rem)_minmax(0,1fr)]">
        <UserListCard users={data?.users || []} truncated={data?.truncated} selectedUserId={selectedId}
          query={query} lockdown={lockdown} loading={saving} onQuery={setQuery}
          onSearch={e => { e.preventDefault(); setSearch(query); }} onRefresh={() => setRevision(n => n + 1)} onSelect={id => { setSelectedId(id); setMessage(''); }} />
        <div className="min-w-0 space-y-0.5">
          {selected ? <>
            <CardFrame title={data.selected?.nickname || 'User details'} bodyClassName="p-1 text-xs text-slate-400">{selectedId}</CardFrame>
            <Tabs defaultTab="permissions">
              <TabList><Tab id="permissions">Permissions</Tab>{lockdown && <Tab id="signals">Signals</Tab>}
                {lockdown && <Tab id="features">Feature state</Tab>}{lockdown && <Tab id="raw">Raw JSON</Tab>}</TabList>
              <TabPanels><TabPanel id="permissions"><PermissionChoices permissions={data.permissions} busy={saving}
                onReset={async () => {
                  if (await confirm(`Reset all permission overrides for ${data.selected?.nickname || selectedId} to the server defaults?`, 'Reset')) {
                    change('access:reset', { userId: selectedId });
                  }
                }}
                onChange={(key, enabled) => change('access:set', { userId: selectedId, key, enabled })} /></TabPanel>
                {lockdown && selectedUser?.id === selectedId && <>
                  <TabPanel id="signals"><UserDetailsCard user={selectedUser} /><SignalsCard user={selectedUser} onAddSignal={handleAddSignal} onRemoveSignal={handleRemoveSignal} /></TabPanel>
                  <TabPanel id="features"><FeatureStateCard key={selectedId} user={selectedUser} onSaveFeature={handleSaveFeature} onDeleteFeature={handleDeleteFeature} /></TabPanel>
                  <TabPanel id="raw"><RawRecordCard user={selectedUser} /></TabPanel></>}
              </TabPanels>
            </Tabs></> : <CardFrame title="User permissions" bodyClassName="p-1 text-sm text-slate-400">{selectedId ? 'Loading permissions…' : 'Select a user to manage their permissions.'}</CardFrame>}
        </div></div></TabPanel>
      <TabPanel id="requests">{data && <AccessRequests {...data} busy={saving} onReview={(action, request) => change(`access:${action}`, request)} />}</TabPanel>
      <TabPanel id="defaults">{data && <PermissionChoices defaults permissions={data.permissions} busy={saving}
        onChange={(key, enabled) => change('access:default', { key, enabled })} />}</TabPanel>
    </TabPanels>
  </Tabs>;
}
