import { useSessionSelector } from '../../core/session/SessionContext.jsx';
import { useSettingsNamespace } from '../../core/settings/index.js';

const defaults = { engine: 'piper' };
const emptyCatalog = [];

export default function useChatSpeechSettings() {
  const catalog = useSessionSelector((state) => state.session?.ttsCapabilities ?? emptyCatalog);
  const { value, save } = useSettingsNamespace('tts', defaults);
  const interruptOwn = value?.interruptOwn !== false;
  const provider = catalog.find((entry) => entry.id === value?.engine)
    ?? catalog.find((entry) => entry.id === defaults.engine)
    ?? catalog[0];
  const saved = provider && (value?.byProvider?.[provider.id]
    ?? (provider.id === value?.engine ? value?.options : undefined));
  const options = Object.fromEntries((provider?.options ?? []).map((field) => [
    field.id, saved?.[field.id] ?? field.default,
  ]));

  function selectProvider(engine) {
    save((current) => ({
      ...current,
      engine,
      byProvider: { ...current?.byProvider, [provider.id]: options },
    }));
  }

  function setOption(id, nextValue) {
    save((current) => ({
      ...current,
      engine: provider.id,
      byProvider: {
        ...current?.byProvider,
        [provider.id]: { ...options, ...current?.byProvider?.[provider.id], [id]: nextValue },
      },
    }));
  }

  return {
    catalog, provider, options, selectProvider, setOption,
    interruptOwn,
    setInterruptOwn: (enabled) => save({ interruptOwn: enabled }),
    payload: provider ? { speak: true, engine: provider.id, options, interruptOwn } : null,
  };
}
