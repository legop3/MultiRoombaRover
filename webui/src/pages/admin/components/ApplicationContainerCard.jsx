// Application Container Card
// Purpose: Updates or restarts the server's container and shows the controller's output.
import { useEffect, useRef, useState } from 'react';
import CardFrame from '../../../ui/CardFrame.jsx';
import { useConfirm } from '../../../ui/Popup/useConfirm.js';
import { checkForApplicationUpdate, restartApplication, updateApplication } from '../api.js';
import useApplicationLifecycle from './useApplicationLifecycle.js';

export default function ApplicationContainerCard({ socket, runSensitive }) {
  const confirm = useConfirm();
  const {
    lifecycle,
    setLifecycle,
    lifecycleError,
    setLifecycleError,
    online,
    output,
    followOutput,
  } = useApplicationLifecycle(socket);
  const [restartRequested, setRestartRequested] = useState(false);
  const [containerTag, setContainerTag] = useState(null);
  const consoleRef = useRef(null);

  useEffect(() => {
    if (followOutput.current && consoleRef.current) consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
  }, [followOutput, output]);

  useEffect(() => {
    if (!restartRequested) return undefined;
    // The socket reconnect is the simplest authoritative success signal: the
    // replacement process is accepting browser connections again.
    const handleReconnect = () => setRestartRequested(false);
    socket.once('connect', handleReconnect);
    return () => socket.off('connect', handleReconnect);
  }, [restartRequested, socket]);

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
  );
}
