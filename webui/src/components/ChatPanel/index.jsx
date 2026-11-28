// Chat Panel
// Purpose: Renders the chat transcript, nickname editor, message composer, and optional TTS controls.
// Scope: Keeps timeline updates isolated from controlled form inputs so incoming chat activity does not
// force the composer DOM to re-commit while a user is simply watching or driving.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import './styles.css';
import { useChatActions, useChatTimeline } from '../../context/ChatContext.jsx';
import { useSessionSelector } from '../../context/SessionContext.jsx';
import { useSettingsNamespace } from '../../settings/index.js';
import useChatMessageHistoryNavigation from '../../hooks/useChatMessageHistoryNavigation.js';
import ChatMessageRow from '../ChatMessageRow/index.jsx';
import CardFrame from '../CardFrame/index.jsx';
import NicknameForm from '../NicknameForm/index.jsx';

const TTS_SETTINGS_DEFAULTS = {
  engine: 'chromegtts',
};

function resolveTtsSettings(settings) {
  return {
    engine: settings?.engine || TTS_SETTINGS_DEFAULTS.engine,
    options: settings?.options || {},
  };
}

function useChatComposerSessionState(allowSpectatorInput) {
  const role = useSessionSelector((state) => state.session?.role || null);
  const operatingMode = useSessionSelector((state) => state.session?.operatingMode || 'rover');
  const currentRoverId = useSessionSelector((state) => state.session?.assignment?.roverId || null);
  const roster = useSessionSelector((state) => state.session?.roster ?? []);
  const ptz = useSessionSelector((state) => state.session?.ptzCamera || null);
  const ttsCapabilities = useSessionSelector((state) => state.session?.ttsCapabilities || []);

  const rover = useMemo(
    () => roster.find((entry) => String(entry.id) === String(currentRoverId)) || null,
    [currentRoverId, roster],
  );
  const ptzTtsSupported = Boolean(
    operatingMode === 'ptz' &&
      ptz?.audio?.enabled &&
      (ptz?.turn?.ownsControl || ptz?.turn?.turnsAhead > 0),
  );

  return {
    canChat: role !== 'spectator' || allowSpectatorInput,
    ttsSupported: Boolean(rover?.media?.tts?.enabled || ptzTtsSupported),
    ttsCapabilities,
  };
}

function ChatMessageList({ fillHeight = false }) {
  const { messages, typing } = useChatTimeline();
  const listRef = useRef(null);
  const sorted = useMemo(() => messages.slice(-200), [messages]);
  const typingRows = useMemo(() => typing || [], [typing]);
  const listClass = fillHeight ? 'flex-1 min-h-0 overflow-y-auto' : 'h-48 overflow-y-auto';

  useEffect(() => {
    if (!listRef.current) return;

    // Keep the transcript pinned to the newest activity. This effect intentionally
    // lives with the timeline subscriber, because scrolling the message list is the
    // only DOM work that should happen when messages or typing indicators change.
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [sorted, typingRows]);

  return (
    <div className={`overflow-y-auto space-y-0.5 px-0 ${listClass}`} ref={listRef}>
      {sorted.length === 0 && typingRows.length === 0 ? (
        <p className="text-sm text-slate-500">No messages yet.</p>
      ) : (
        sorted.map((msg) => <ChatMessageRow key={msg.id} message={msg} />)
      )}
      {typingRows.map((entry) => (
        <ChatMessageRow key={`typing-${entry.typingId || entry.id}`} message={entry} variant="typing" />
      ))}
    </div>
  );
}

const MemoizedNicknameForm = memo(NicknameForm);

function TtsControls({
  ttsSupported,
  speak,
  onSpeakChange,
  engine,
  capabilities,
  settings,
  saveTtsSettings,
}) {
  if (!ttsSupported) return null;
  const provider = capabilities.find((entry) => entry.id === engine) || capabilities[0] || { options: [] };
  const options = provider.options || [];
  const values = (option) => option.type === 'select'
    ? option.values
    : Array.from({ length: Math.floor((option.max - option.min) / option.step) + 1 }, (_, index) => Number((option.min + index * option.step).toFixed(2)));

  // Native selects include generous built-in padding and try to preserve the
  // width of their longest option. Removing horizontal padding and forcing
  // min-w-0 lets the row stay intact while keeping labels readable.
  const compactSelectClass = 'field-input min-w-0 max-w-full px-0 text-xs';

  return (
    <div className="chat-composer-tts">
      <label className="flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs text-slate-300">
        <input
          type="checkbox"
          checked={speak}
          onChange={(event) => onSpeakChange(event.target.checked)}
          className="accent-cyan-500"
        />
        <span>Speak</span>
      </label>
      <select
        value={engine}
        onChange={(event) => {
          const next = event.target.value;
          const nextProvider = capabilities.find((entry) => entry.id === next);
          const nextOptions = Object.fromEntries((nextProvider?.options || []).map((option) => [option.id, option.default]));
          saveTtsSettings((current) => ({ ...(current || {}), engine: next, options: nextOptions }));
        }}
        className={`${compactSelectClass} w-22 shrink`}
      >
        {capabilities.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
      </select>
      {options.map((option) => (
      <select key={option.id} value={settings?.options?.[option.id] ?? option.default}
          onChange={(event) => saveTtsSettings((current) => ({ ...(current || {}), options: { ...(current?.options || {}), [option.id]: option.type === 'number' ? Number(event.target.value) : event.target.value } }))}
          className={`${compactSelectClass} w-20 shrink`}>
          {values(option).map((value) => <option key={String(value)} value={value}>{option.label} {value}</option>)}
        </select>
      ))}
    </div>
  );
}

function ChatComposer({
  allowSpectatorInput = false,
  hideSpectatorNotice = false,
  inputTarget = 'panel',
}) {
  const {
    sendMessage,
    registerInputRef,
    onInputFocus,
    onInputBlur,
    blurChat,
    setTypingActive,
  } = useChatActions();
  const { canChat, ttsSupported, ttsCapabilities } = useChatComposerSessionState(allowSpectatorInput);
  const {
    value: ttsSettings,
    save: saveTtsSettings,
  } = useSettingsNamespace('tts', TTS_SETTINGS_DEFAULTS);
  const {
    engine,
    options,
  } = resolveTtsSettings(ttsSettings);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [speak, setSpeak] = useState(true);
  const { navigateHistory, resetHistoryNavigation } = useChatMessageHistoryNavigation();
  const effectiveSpeak = ttsSupported && speak;
  const ttsPayload = useMemo(() => {
    if (!effectiveSpeak) return null;

    // The payload is derived during render from the current settings instead of
    // mirrored into local state. That removes an effect-driven state sync path and
    // keeps the composer render count tied to real user/settings changes.
    return { speak: true, engine, options };
  }, [effectiveSpeak, engine, options]);

  async function handleSend(event) {
    event.preventDefault();
    if (!canChat) return;

    // Allow users to type "\n" to represent a newline in messages. This keeps the
    // single-line composer compatible with users who still want line breaks in the
    // delivered chat payload.
    const normalizedDraft = draft.replace(/\\n/g, '\n');
    const clean = normalizedDraft.trim();
    if (!clean) return;

    setSending(true);
    try {
      await sendMessage(clean, ttsPayload);
      setDraft('');
      resetHistoryNavigation();
      blurChat();
      setTypingActive(false);
    } catch (err) {
      alert(err.message);
    } finally {
      setSending(false);
    }
  }

  // The composer class owns the responsive row behavior in CSS. A container
  // query is used instead of JavaScript so the layout responds to the actual
  // panel width, which matters because this component appears in sidebars and
  // mobile layouts that do not map cleanly to viewport breakpoints.
  return (
    <form className="chat-composer" onSubmit={handleSend}>
      <div className="chat-composer-nickname">
        <MemoizedNicknameForm compact />
      </div>
      <input
        className="field-input chat-composer-input"
        value={draft}
        onChange={(event) => {
          const next = event.target.value;
          // A direct edit starts a fresh history traversal. This prevents an
          // old ArrowDown position from overwriting text the user just typed.
          resetHistoryNavigation();
          setDraft(next);
          setTypingActive(Boolean(next.trim()));
        }}
        onFocus={(event) => {
          onInputFocus(event);
          setTypingActive(Boolean(draft.trim()));
        }}
        onBlur={(event) => {
          onInputBlur(event);
          setTypingActive(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            const recalledDraft = navigateHistory(event.key === 'ArrowUp' ? 'previous' : 'next', draft);
            if (recalledDraft !== null) {
              event.preventDefault();
              setDraft(recalledDraft);
              setTypingActive(Boolean(recalledDraft.trim()));
            }
            return;
          }
          if (event.key === 'Enter' && !draft.trim()) {
            event.preventDefault();
            blurChat();
            setTypingActive(false);
          }
        }}
        ref={(el) => registerInputRef(el, { target: inputTarget })}
        placeholder={canChat ? 'Type a message…' : hideSpectatorNotice ? '' : 'Spectators cannot chat'}
        disabled={!canChat}
      />
      <button
        type="submit"
        disabled={!canChat || sending}
        className="button-dark chat-composer-send disabled:opacity-50"
      >
        {sending ? '...' : 'Send'}
      </button>
      <TtsControls
        ttsSupported={ttsSupported}
        speak={effectiveSpeak}
        onSpeakChange={setSpeak}
        engine={engine}
        capabilities={ttsCapabilities}
        settings={ttsSettings}
        saveTtsSettings={saveTtsSettings}
      />
    </form>
  );
}

const MemoizedChatMessageList = memo(ChatMessageList);
const MemoizedChatComposer = memo(ChatComposer);

export default function ChatPanel({
  hideInput = false,
  hideSpectatorNotice = false,
  fillHeight = false,
  allowSpectatorInput = false,
  title = 'Chat and speech',
  minimal = false,
  inputTarget = 'panel',
}) {
  const effectiveHideInput = minimal || hideInput;
  const effectiveTitle = minimal ? '' : title;

  return (
    <CardFrame
      title={effectiveTitle}
      hideHeader={minimal || !effectiveTitle}
      fillHeight={fillHeight}
      bodyClassName="space-y-0.5 text-base"
    >
      <MemoizedChatMessageList fillHeight={fillHeight} />
      {!effectiveHideInput && (
        <MemoizedChatComposer
          allowSpectatorInput={allowSpectatorInput}
          hideSpectatorNotice={hideSpectatorNotice}
          inputTarget={inputTarget}
        />
      )}
    </CardFrame>
  );
}
