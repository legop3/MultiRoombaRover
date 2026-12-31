import { useMemo, useState } from 'react';
import SchemaConfigurationForm from './SchemaConfigurationForm.jsx';
import { updateConfiguration } from '../api.js';

export default function NetworkRouterSettings({ configuration, socket, runSensitive, onSnapshot }) {
  const { config, revision, configuredSecrets } = configuration;
  const schema = useMemo(() => ({
    type: 'object', properties: { networkHealth: configuration.schema.properties.networkHealth },
  }), [configuration.schema]);
  const [draft, setDraft] = useState(() => ({ networkHealth: config.networkHealth }));
  const [secretOperations, setSecrets] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const host = draft?.networkHealth?.host;
  const port = draft?.networkHealth?.port;
  const operation = secretOperations['networkHealth.community'];
  const community = operation?.action === 'clear' ? '' : operation?.value;
  const target = useMemo(() => ({ host, port, community }), [host, port, community, revision]);
  const [probe, setProbe] = useState(null);
  const result = probe?.target === target ? probe : null;
  const interfaces = result?.interfaces;
  const formSchema = useMemo(() => {
    if (!interfaces?.length) return schema;
    const section = schema.properties.networkHealth;
    const interfaceField = {
      ...section.properties.interfaceIndex,
      title: 'WAN interface',
      oneOf: interfaces.map(({ name, index }) => ({ title: name + ' (' + index + ')', const: index })),
    };
    return { ...schema, properties: { ...schema.properties, networkHealth: {
      ...section, properties: { ...section.properties, interfaceIndex: interfaceField },
    } } };
  }, [schema, interfaces]);

  async function testConnection() {
    setProbe({ target, pending: true, message: 'Contacting router…' });
    try {
      if (!socket.connected) throw new Error('Rover server disconnected.');
      const reply = await socket.timeout(14000).emitWithAck('adminConfig:testNetworkConnection', target);
      if (reply.error) throw new Error(reply.error);
      const message = reply.interfaces.length
        ? 'Router replied. Choose the WAN interface above. Listed interfaces have readable upload counters.'
        : 'Router replied, but no readable 64-bit upload counters were found.';
      setProbe(current => current?.target === target ? { target, interfaces: reply.interfaces, message } : current);
    } catch (error) {
      setProbe(current => current?.target === target ? { target, message: error.message } : current);
    }
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      const response = await runSensitive(() => updateConfiguration(socket, {
        expectedRevision: revision, value: { ...config, ...draft }, secretOperations,
      }));
      onSnapshot(response.snapshot);
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  return <details className="surface p-2 text-sm">
    <summary>Router settings</summary>
    <SchemaConfigurationForm schema={formSchema} value={draft} onChange={setDraft}
      disabled={saving} configuredSecrets={configuredSecrets} secretOperations={secretOperations}
      setSecretOperation={(path, change) => setSecrets(change ? { [path]: change } : {})} />
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" className="button-dark" disabled={!host || saving || result?.pending} onClick={testConnection}>Test connection</button>
      <button type="button" className="button-dark" disabled={saving} onClick={save}>Save settings</button>
      <span role="status">{error || result?.message}</span>
    </div>
  </details>;
}
