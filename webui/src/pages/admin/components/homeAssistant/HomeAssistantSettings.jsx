// Home Assistant Settings
// Purpose: Edits the Home Assistant sections of the server configuration with live choices from Home Assistant.
// Scope: Saves the same complete configuration document, as an ordinary revision, as the general editor.
import { useCallback, useEffect, useMemo, useState } from 'react';
import CardFrame from '../../../../ui/CardFrame.jsx';
import { getHomeAssistantCatalog, getHomeAssistantStatus, updateConfiguration } from '../../api.js';
import ConfigurationProblems from '../ConfigurationProblems.jsx';
import SchemaConfigurationForm from '../SchemaConfigurationForm.jsx';
import useStickyToolbar from '../useStickyToolbar.js';
import ButtonFinder from './ButtonFinder.jsx';
import { DeviceButtonPicker, EntityPicker } from './pickers.jsx';
import { HOME_ASSISTANT_SECTIONS } from './sections.js';

const STATUS_INTERVAL_MS = 5000;

const LightPicker = (props) => <EntityPicker {...props} options={{ ...props.options, domains: ['light', 'switch'] }} />;
const SwitchPicker = (props) => <EntityPicker {...props} options={{ ...props.options, domains: ['switch'] }} />;

const WIDGETS_BY_PATH = {
  'homeAssistant.entities[].id': LightPicker,
  'homeAssistant.buttons[].deviceTrigger': DeviceButtonPicker,
  'homeAssistant.buttons[].entityId': EntityPicker,
  'homeAssistant.lift.upSwitch': SwitchPicker,
  'homeAssistant.lift.downSwitch': SwitchPicker,
  'homeAssistantActivities.items[].id': EntityPicker,
};

const pickSections = (value) => Object.fromEntries(HOME_ASSISTANT_SECTIONS.map((key) => [key, value[key]]));

function describeConnection(status) {
  if (!status) return 'Checking connection…';
  if (!status.enabled) return 'Home Assistant is turned off.';
  if (status.connected) return 'Connected to Home Assistant.';
  return status.error || 'Connecting to Home Assistant…';
}

function describePublished({ published }) {
  if (!published.enabled) return 'Published entities are turned off.';
  if (published.error) return `Published entities failed: ${published.error}`;
  return published.active ? 'Published entities are active.' : 'Published entities are waiting for Home Assistant.';
}

export default function HomeAssistantSettings({ snapshot, socket, runSensitive, onSnapshot }) {
  const { config, revision, configuredSecrets, schema: completeSchema } = snapshot.configuration;
  const saved = useMemo(() => pickSections(config), [config]);
  const schema = useMemo(() => ({ type: 'object', properties: pickSections(completeSchema.properties) }), [completeSchema]);
  const [draft, setDraft] = useState(saved);
  const [secretOperations, setSecretOperations] = useState({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(null);
  const [status, setStatus] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState('');
  const { editorRef, toolbarRef } = useStickyToolbar();
  const connected = Boolean(status?.connected);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved) || Object.keys(secretOperations).length > 0;

  useEffect(() => {
    let active = true;
    const refresh = () => {
      // Socket.IO would queue polls while disconnected and send them all later.
      if (!socket.connected) return;
      getHomeAssistantStatus(socket).then((next) => { if (active) setStatus(next); }).catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, STATUS_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [socket]);

  const loadCatalog = useCallback(() => {
    setCatalogError('');
    getHomeAssistantCatalog(socket).then(setCatalog).catch((error) => setCatalogError(error.message));
  }, [socket]);

  useEffect(() => {
    if (connected) loadCatalog();
  }, [connected, loadCatalog]);

  function addButton(source) {
    setDraft((current) => ({
      ...current,
      homeAssistant: {
        ...current.homeAssistant,
        buttons: [...current.homeAssistant.buttons, { ...source, action: 'humanAlert', cooldownMs: 1000 }],
      },
    }));
  }

  async function save() {
    setSaving(true);
    setProblem(null);
    try {
      const response = await runSensitive(() => updateConfiguration(socket, {
        value: { ...config, ...draft }, expectedRevision: revision, secretOperations,
      }));
      onSnapshot(response.snapshot);
    } catch (error) {
      setProblem(error);
    } finally {
      setSaving(false);
    }
  }

  const buttonErrors = Object.entries(status?.buttonErrors || {});

  return (
    <div ref={editorRef} className="configuration-editor">
      <CardFrame title="Home Assistant" meta={`revision ${revision}`} clipOverflow={false} bodyClassName="p-0.5">
        <div ref={toolbarRef} className="configuration-toolbar sticky top-0 z-20 mb-0.5 space-y-0.5 border border-neutral-500/60 bg-neutral-900/95 p-0.5 text-sm backdrop-blur-sm">
          <p role="status">{describeConnection(status)} {connected ? describePublished(status) : ''}</p>
          <div className="flex flex-wrap gap-0.5">
            <button type="button" className="button-dark" disabled={!connected} onClick={loadCatalog}>Refresh choices</button>
            <button type="button" className="button-dark" disabled={!dirty || saving} onClick={() => {
              setDraft(saved);
              setSecretOperations({});
            }}>Reset</button>
            <button type="button" className="button-dark" disabled={!dirty || saving} onClick={save}>{saving ? 'Applying…' : 'Save configuration'}</button>
          </div>
        </div>
        <ConfigurationProblems application={snapshot.configurationApplication}
          error={problem?.message || (catalogError && `Could not load choices: ${catalogError}`)}
          validationErrors={problem?.validationErrors || []} />
        {buttonErrors.map(([key, message]) => (
          <p key={key} className="text-xs text-amber-200">Button {key.split('/').at(-1)} is not working: {message}</p>
        ))}
        <ButtonFinder socket={socket} connected={connected} onAdd={addButton} />
        <SchemaConfigurationForm schema={schema} value={draft} onChange={setDraft} disabled={saving}
          liveData={catalog} widgetsByPath={WIDGETS_BY_PATH} configuredSecrets={configuredSecrets}
          secretOperations={secretOperations} setSecretOperation={(path, operation) => setSecretOperations((current) => {
            const next = { ...current };
            if (operation) next[path] = operation;
            else delete next[path];
            return next;
          })} />
      </CardFrame>
    </div>
  );
}
