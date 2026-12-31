// Administration Overview
// Purpose: Summarizes configuration state, revision history, audit history, and links to existing health/report surfaces.
// Scope: Presents persisted administration metadata without duplicating operational service implementations.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import CardFrame from '../../components/CardFrame/index.jsx';
import { useConfirm } from '../../components/Popup/useConfirm.js';
import {
  checkForApplicationUpdate,
  getApplicationLifecycleStatus,
  restartApplication,
  restoreConfigurationRevision,
  updateApplication,
} from '../api.js';

function formatDate(value) {
  return Number.isFinite(Number(value)) ? new Date(Number(value)).toLocaleString() : 'unknown';
}

export default function AdminOverview({ snapshot, socket, runSensitive, onSnapshot }) {
  const confirm = useConfirm();
  const config = snapshot.configuration;
  const [restartRequested, setRestartRequested] = useState(false);
  const [lifecycle, setLifecycle] = useState(null);
  const [lifecycleError, setLifecycleError] = useState('');
  const [containerTag, setContainerTag] = useState(null);

  const [online, setOnline] = useState(socket.connected);
  const [output, setOutput] = useState('');
  const consoleRef = useRef(null);
  const followOutput = useRef(true);

  useEffect(() => {
    let generation = 0;
    let timer;
    let cursor = { id: '', offset: 0 };
    async function refresh(token) {
      if (!socket.connected || token !== generation) return;
      let delay = 1000;
      try {
        const { lifecycle: next } = await getApplicationLifecycleStatus(socket, cursor);
        if (token !== generation) return;
        setLifecycle(next);
        if (next.available) {
          const append = next.operationId === cursor.id;
          if (!append) followOutput.current = true;
          setOutput((previous) => (append ? previous : '') + (next.output || ''));
          cursor = { id: next.operationId || '', offset: next.nextOffset || 0 };
          if (next.more) delay = 0;
        }
        setLifecycleError('');
      } catch (error) {
        if (token === generation) setLifecycleError(error.message);
      }
      if (token === generation) timer = window.setTimeout(() => refresh(token), delay);
    }
    function connectionChanged() {
      window.clearTimeout(timer);
      setOnline(socket.connected);
      refresh(++generation);
    }
    socket.on('connect', connectionChanged);
    socket.on('disconnect', connectionChanged);
    connectionChanged();
    return () => {
      generation++;
      window.clearTimeout(timer);
      socket.off('connect', connectionChanged);
      socket.off('disconnect', connectionChanged);
    };
  }, [socket]);

  useEffect(() => {
    if (followOutput.current && consoleRef.current) consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
  }, [output]);

  useEffect(() => {
    if (!restartRequested) return undefined;
    // The socket reconnect is the simplest authoritative success signal: the
    // replacement process is accepting browser connections again.
    const handleReconnect = () => setRestartRequested(false);
    socket.once('connect', handleReconnect);
    return () => socket.off('connect', handleReconnect);
  }, [restartRequested, socket]);

  async function restore(revision) {
    if (!await confirm(`Restore configuration revision ${revision}? This creates and immediately applies a new active revision.`, 'Restore')) return;
    try {
      const response = await runSensitive(() => restoreConfigurationRevision(socket, {
        revision,
        expectedRevision: config.revision,
      }));
      onSnapshot(response.snapshot);
    } catch (error) {
      window.alert(error.message);
    }
  }

  async function restart() {
    if (!await confirm('Restart the MultiRover application now? Connected rovers and browsers will disconnect briefly; the server host will not reboot.', 'Restart')) return;
    setRestartRequested(true);
    try {
      await runSensitive(() => restartApplication(socket));
    } catch (error) {
      setRestartRequested(false);
      window.alert(error.message);
    }
  }

  async function checkForUpdate() {
    try {
      const response = await runSensitive(() => checkForApplicationUpdate(socket, containerTag?.trim()));
      setLifecycle(response.lifecycle);
    } catch (error) {
      setLifecycleError(error.message);
    }
  }

  async function update() {
    const tag = containerTag === null ? undefined : containerTag.trim();
    const target = tag === undefined ? lifecycle.targetImage : `${lifecycle.repository}:${tag}`;
    if (!await confirm(`Pull ${target} and replace the application container now? The page will reconnect automatically.`, 'Update')) return;
    try {
      const response = await runSensitive(() => updateApplication(socket, tag));
      setLifecycle(response.lifecycle);

    } catch (error) {
      setLifecycleError(error.message);
    }
  }

  const lifecycleBusy = lifecycle?.state === 'running';
  const lifecycleAvailable = Boolean(lifecycle?.available);
  const target = containerTag === null ? lifecycle?.targetImage : `${lifecycle?.repository}:${containerTag.trim()}`;
  const invalidTag = containerTag !== null && !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(containerTag.trim());
  const disableImageAction = !online || !lifecycleAvailable || lifecycleBusy || invalidTag;

  return (
    <div className="space-y-0.5">
      <CardFrame title="Administration overview" meta={`revision ${config.revision}`} bodyClassName="grid gap-0.5 p-0.5 md:grid-cols-3">
        <div className="surface p-1"><p className="text-xs text-slate-400">Active revision</p><p className="text-xl font-semibold">{config.revision}</p></div>
        <div className="surface p-1"><p className="text-xs text-slate-400">Administrators</p><p className="text-xl font-semibold">{snapshot.administrators.length}</p></div>
        <div className="surface p-1"><p className="text-xs text-slate-400">Last configuration save</p><p className="text-sm font-semibold">{formatDate(config.createdAt)}</p></div>
      </CardFrame>
      <CardFrame title="Existing administration surfaces" bodyClassName="flex flex-wrap gap-0.5 p-0.5 text-sm">
        <Link className="button-dark" to="/reports">Open fleet reports</Link>
        <Link className="button-dark" to="/">Open driver application</Link>
      </CardFrame>
      <CardFrame title="Application container" meta={lifecycleAvailable ? lifecycle?.state : 'controller unavailable'} bodyClassName="space-y-1 p-1 text-sm">
        <div className="surface max-w-4xl space-y-0.5 p-1 text-slate-300">
          {!online && <p className="text-amber-300">Waiting for application to reconnect…</p>}
          {lifecycleAvailable ? (
            <div className="space-y-0.5 break-all">
              <p>Repository: {lifecycle.repository}</p>
              <p>Selected image: {lifecycle.targetImage}</p>
              <p>Running image: {lifecycle.runningImage}</p>
              <p>Compose image: {lifecycle.configuredImage}</p>
              {lifecycle.targetImage !== lifecycle.configuredImage ? <p className="text-amber-300">A manual Compose deployment may restore the Compose image.</p> : null}
            </div>
          ) : null}
          {lifecycle?.message ? <p className="text-slate-400">{lifecycle.message}</p> : null}
          {lifecycle?.rollback ? <p>Rollback: {lifecycle.rollback.status}{lifecycle.rollback.error ? ` - ${lifecycle.rollback.error}` : ''}</p> : null}
          {lifecycleError ? <p className="text-red-300">{lifecycleError}</p> : null}
        </div>
        <label className="flex max-w-md flex-col gap-0.5">
          <span>Container tag</span>
          <input
            className="field-input w-full"
            value={containerTag ?? lifecycle?.selectedTag ?? ''}
            placeholder="Enter a tag"
            maxLength={128}
            disabled={!online || !lifecycleAvailable || lifecycleBusy}
            onChange={(event) => setContainerTag(event.target.value)}
          />
          <span className="text-xs text-slate-400">Target image: {target}</span>
        </label>
        <div className="flex flex-wrap gap-0.5">
          <button type="button" className="button-dark" disabled={disableImageAction} onClick={checkForUpdate}>
            {lifecycle?.operation === 'check' && lifecycleBusy ? 'Checking for update…' : 'Check for update'}
          </button>
          <button type="button" className="button-danger" disabled={disableImageAction} onClick={update}>
            {lifecycle?.operation === 'update' && lifecycleBusy ? 'Updating application…' : 'Update and restart'}
          </button>
          <button type="button" className="button-danger" disabled={!online || restartRequested || lifecycleBusy} onClick={restart}>
            {restartRequested ? 'Waiting for application…' : 'Restart application'}
          </button>
        </div>
        {lifecycle?.operationId && (
          <div>
            <p className="mb-0.5 break-all font-mono text-xs">{lifecycle.operation} · {lifecycle.operationTarget} · {lifecycle.operationId}</p>
            <pre ref={consoleRef} onScroll={(event) => {
              const panel = event.currentTarget;
              followOutput.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 24;
            }} aria-label="Container operation output" tabIndex={0} className="max-h-96 overflow-auto whitespace-pre-wrap break-all bg-neutral-950 p-1 font-mono text-xs text-slate-200">{output || 'Waiting for controller output…'}</pre>
          </div>
        )}
      </CardFrame>
      <CardFrame title="Configuration revisions" meta={snapshot.revisions.length} bodyClassName="max-h-64 overflow-y-auto p-0.5 text-xs">
        {snapshot.revisions.map((revision) => (
          <div key={revision.revision} className="surface mb-0.5 grid items-center gap-0.5 p-0.5 md:grid-cols-[5rem_1fr_1fr_1fr_auto]">
            <span>#{revision.revision}</span><span>{formatDate(revision.createdAt)}</span><span>{revision.actor}</span><span>{revision.source}</span>
            <button type="button" className="button-dark text-xs" disabled={revision.revision === config.revision} onClick={() => restore(revision.revision)}>Restore</button>
          </div>
        ))}
      </CardFrame>
      <CardFrame title="Persistent audit history" meta={snapshot.auditEvents.length} bodyClassName="max-h-96 overflow-y-auto p-0.5 text-xs">
        {snapshot.auditEvents.map((event) => (
          <div key={event.id} className="surface mb-0.5 grid gap-0.5 p-0.5 md:grid-cols-[10rem_10rem_1fr]">
            <span>{formatDate(event.createdAt)}</span><span>{event.actor}</span><span>{event.action}</span>
          </div>
        ))}
      </CardFrame>
    </div>
  );
}
