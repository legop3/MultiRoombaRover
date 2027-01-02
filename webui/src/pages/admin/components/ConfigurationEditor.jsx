// Complete Configuration Editor
// Purpose: Connects the one hierarchical configuration form to revision, secret, validation, and save behavior.
// Scope: Edits and saves one complete configuration document as one immutable revision.
import { useEffect, useMemo, useState } from 'react';
import CardFrame from '../../../ui/CardFrame.jsx';
import { useConfirm } from '../../../ui/Popup/useConfirm.js';
import { importAdminConfigurationFile, updateConfiguration } from '../api.js';
import SchemaConfigurationForm from './SchemaConfigurationForm.jsx';
import ConfigurationProblems from './ConfigurationProblems.jsx';
import { HOME_ASSISTANT_SECTIONS } from './homeAssistant/sections.js';
import useStickyToolbar from './useStickyToolbar.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export default function ConfigurationEditor({ snapshot, socket, runSensitive, onSnapshot, onReload }) {
  const confirm = useConfirm();
  const serverValue = snapshot?.configuration?.config;
  const completeSchema = snapshot?.configuration?.schema;
  // Home Assistant has its own page. Its values stay in this draft, so saving
  // here still writes the one complete document.
  const schema = useMemo(() => completeSchema && {
    ...completeSchema,
    properties: Object.fromEntries(Object.entries(completeSchema.properties)
      .filter(([key]) => !HOME_ASSISTANT_SECTIONS.includes(key))),
  }, [completeSchema]);
  const revision = snapshot?.configuration?.revision;
  const [draft, setDraft] = useState(() => clone(serverValue));
  const [secretOperations, setSecretOperations] = useState({});
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [configurationFile, setConfigurationFile] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState([]);
  const { editorRef, toolbarRef } = useStickyToolbar();

  useEffect(() => {
    setDraft(clone(serverValue));
    setSecretOperations({});
    setError('');
    setConfigurationFile(null);
    setValidationErrors([]);
  }, [revision, serverValue]);

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(serverValue) || Object.keys(secretOperations).length > 0,
    [draft, secretOperations, serverValue],
  );
  const busy = saving || importing;

  if (!serverValue || !schema) {
    return <p className="surface p-1 text-sm text-red-200">The configuration document is unavailable.</p>;
  }

  const setSecretOperation = (path, operation) => setSecretOperations((current) => {
    const next = { ...current };
    if (operation) next[path] = operation;
    else delete next[path];
    return next;
  });

  async function save() {
    setSaving(true);
    setError('');
    setValidationErrors([]);
    try {
      const response = await runSensitive(() => updateConfiguration(socket, {
        value: draft,
        expectedRevision: revision,
        secretOperations,
      }));
      onSnapshot(response.snapshot);
    } catch (saveError) {
      setError(saveError.message);
      setValidationErrors(saveError.validationErrors || []);
    } finally {
      setSaving(false);
    }
  }

  async function importSelectedConfiguration() {
    if (!configurationFile) return;
    /*
      Import replaces the complete draft and applies it immediately, so the
      confirmation names both consequences before reading or transmitting the
      operator-selected file. Administrator accounts remain owned by the
      initialized database and are never imported from this screen.
    */
    const confirmed = await confirm(
      'Replace the current configuration with this YAML file and apply it now? Any unsaved edits will be discarded. Administrator accounts in the file will be ignored.',
      'Replace and apply',
    );
    if (!confirmed) return;

    setImporting(true);
    setError('');
    setNotice('');
    setValidationErrors([]);
    try {
      const yamlText = await configurationFile.text();
      const response = await runSensitive(() => importAdminConfigurationFile(socket, {
        fileName: configurationFile.name,
        yaml: yamlText,
        expectedRevision: revision,
      }));
      onSnapshot(response.snapshot);
      setNotice(response.ignoredAdministratorCount > 0
        ? `Configuration imported and applied. ${response.ignoredAdministratorCount} administrator entr${response.ignoredAdministratorCount === 1 ? 'y was' : 'ies were'} ignored.`
        : 'Configuration imported and applied.');
    } catch (importError) {
      setError(importError.message);
      setValidationErrors(importError.validationErrors || []);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div ref={editorRef} className="configuration-editor">
      <CardFrame title="Configuration" meta={`revision ${revision}`} clipOverflow={false} bodyClassName="p-0.5">
        <div ref={toolbarRef} className="configuration-toolbar sticky top-0 z-20 mb-0.5 space-y-0.5 border border-neutral-500/60 bg-neutral-900/95 p-0.5 backdrop-blur-sm">
          <p className="text-xs text-slate-400">Saving applies the complete revision immediately and reloads each affected service.</p>
          {/* All document actions stay together at the start of the toolbar. The
              editor may use a wide canvas, but width is never used to separate a
              control from the content that explains it. */}
          <div className="flex flex-wrap gap-0.5">
            <button type="button" className="button-dark" disabled={busy} onClick={onReload}>Reload</button>
            <button type="button" className="button-dark" disabled={!dirty || busy} onClick={() => {
              setDraft(clone(serverValue));
              setSecretOperations({});
            }}>Reset</button>
            <button type="button" className="button-dark" disabled={!dirty || busy} onClick={save}>{saving ? 'Applying…' : 'Save configuration'}</button>
          </div>
        </div>
      <CardFrame title="Import legacy YAML" bodyClassName="space-y-0.5 p-1 text-sm" clipOverflow={false}>
        <p className="text-sm text-slate-300">Replace this configuration from an explicitly selected legacy file. Unknown old settings and administrator accounts are ignored; current settings are validated and applied immediately.</p>
        {/* Keep the picker and its action beside each other at the start of the
            card. The configuration canvas can be wide, but this local action
            should never be separated from the file it operates on. */}
        <div className="flex max-w-3xl flex-col gap-0.5 md:flex-row">
          <input
            key={revision}
            className="field-input min-w-0 flex-1"
            type="file"
            accept=".yaml,.yml,text/yaml"
            disabled={busy}
            onChange={(event) => setConfigurationFile(event.target.files?.[0] || null)}
          />
          <button type="button" className="button-dark" disabled={busy || !configurationFile} onClick={importSelectedConfiguration}>
            {importing ? 'Importing…' : 'Import selected YAML'}
          </button>
        </div>
      </CardFrame>
      <ConfigurationProblems application={snapshot.configurationApplication} error={error} validationErrors={validationErrors} />
      {notice ? <p className="border border-emerald-500/60 bg-emerald-950/40 p-1 text-sm text-emerald-100">{notice}</p> : null}
      <SchemaConfigurationForm
        schema={schema}
        value={draft}
        onChange={(next) => setDraft((current) => ({ ...current, ...next }))}
        configuredSecrets={snapshot.configuration.configuredSecrets}
        secretOperations={secretOperations}
        setSecretOperation={setSecretOperation}
      />
      </CardFrame>
    </div>
  );
}
