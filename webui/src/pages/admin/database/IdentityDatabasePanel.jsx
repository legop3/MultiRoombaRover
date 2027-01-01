import { PermissionChoices, AccessRequests } from './UserAccessPanel.jsx';
import { useEffect, useState } from 'react';
import CardFrame from '../../../ui/CardFrame.jsx';
import { useConfirm } from '../../../ui/Popup/useConfirm.js';
import Tabs, { Tab, TabList, TabPanel, TabPanels } from '../../../ui/Tabs.jsx';
import { useSocket } from '../../../core/socket/SocketContext.jsx';
import {
  addSignal,
  deleteFeatureState,
  getUser,
  emitIdentityAdmin,
  removeSignal,
  updateFeatureState,
} from './identityDatabaseApi.js';
import UserListCard from './UserListCard.jsx';
import { UserDetailsCard, SignalsCard, FeatureStateCard, RawRecordCard } from './IdentityCards.jsx';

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
