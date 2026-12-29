// Chat Panel
// Purpose: Renders the chat transcript, nickname editor, message composer, and optional TTS controls.
// Scope: Keeps timeline updates isolated from controlled form inputs so incoming chat activity does not
// force the composer DOM to re-commit while a user is simply watching or driving.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './styles.css';
import { useChatActions, useChatTimeline } from '../../context/ChatContext.jsx';
import { useSessionSelector } from '../../context/SessionContext.jsx';
import useChatSpeechSettings from '../../hooks/useChatSpeechSettings.js';
import useChatMessageHistoryNavigation from '../../hooks/useChatMessageHistoryNavigation.js';
import { useSettingsNamespace } from '../../settings/index.js';
import { DEFAULT_CHAT_TEXT_COLOR } from '../../settings/namespaces.js';
import ChatColorPicker from '../ChatColorPicker/index.jsx';
import ChatMessageRow from '../ChatMessageRow/index.jsx';
import CardFrame from '../CardFrame/index.jsx';
import NicknameForm from '../NicknameForm/index.jsx';

function useChatComposerSessionState(allowSpectatorInput) {
  const role = useSessionSelector((state) => state.session?.role || null);
  const operatingMode = useSessionSelector((state) => state.session?.operatingMode || 'rover');
  const currentRoverId = useSessionSelector((state) => state.session?.assignment?.roverId || null);
  const roster = useSessionSelector((state) => state.session?.roster ?? []);
  const ptz = useSessionSelector((state) => state.session?.ptzCamera || null);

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
    ttsSupported: Boolean(rover?.media?.audioPlayback?.enabled || ptzTtsSupported),
  };
}

// How close (px) to the bottom counts as "pinned"; small slack avoids
// unpinning on rounding noise from sub-pixel/scaled layouts.
const STICK_TO_BOTTOM_PX = 4;

function ChatMessageList({ fillHeight = false }) {
  const { messages, typing, showHidden } = useChatTimeline();
  const listRef = useRef(null);
  // Whether the user is currently at/near the bottom. Scroll-position work only
  // re-pins when stuck; a user who scrolled up reading history stays put.
  const stickToBottomRef = useRef(true);
  const sorted = useMemo(
    () => showHidden ? messages : messages.filter((message) => message?.hidden !== true),
    [messages, showHidden],
  );
  const typingRows = useMemo(() => typing || [], [typing]);
  const listClass = fillHeight ? 'flex-1 min-h-0 overflow-y-auto' : 'h-48 overflow-y-auto';

  const pinToBottom = useCallback(() => {
    const el = listRef.current;
    if (!el || el.closest('[inert]')) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  // Keep the transcript pinned to the newest activity. This effect intentionally
  // lives with the timeline subscriber, because scrolling the message list is the
  // only DOM work that should happen when messages or typing indicators change.
  useEffect(() => {
    pinToBottom();
  }, [sorted, typingRows, pinToBottom]);

  // Re-pin when the scrollport resizes (e.g. the page layout changes the chat
  // region's height, or the window is resized), but only while stuck to bottom.
  // scrollTop is not adjusted by the browser on resize, so without this the
  // transcript drifts off the newest message and never recovers.
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (!stickToBottomRef.current) return;
      pinToBottom();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pinToBottom]);

  return (
    <div
      className={`overflow-y-auto space-y-0.5 px-0 ${listClass}`}
      ref={listRef}
      onScroll={(event) => {
        const el = event.currentTarget;
        stickToBottomRef.current =
          el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_TO_BOTTOM_PX;
      }}
    >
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

function SpeechSettings({ catalog, provider, options, selectProvider, setOption }) {
  return (
    <div className="chat-speech-settings">
      <label>
        Engine
        <select className="field-input" value={provider.id} onChange={(event) => selectProvider(event.target.value)}>
          {catalog.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {provider.options?.map((definition) => {
        const field = { ...definition, ...definition.byVoice?.[options.voice] };
        if (field.hidden) return null;
        const value = options[field.id];
        let control;
        if (field.type === 'boolean') {
          control = <input type="checkbox" checked={value === true}
            onChange={(event) => setOption(field.id, event.target.checked)} />;
        } else if (field.type === 'number') {
          control = <input key={`${field.min}:${field.max}`} className="field-input" type="number"
            min={field.min} max={field.max} step={field.step} defaultValue={value ?? ''}
            placeholder={field.default == null ? 'Voice default' : String(field.default)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            onBlur={(event) => {
              const input = event.currentTarget;
              const number = input.valueAsNumber;
              const next = Number.isFinite(number)
                ? Math.min(field.max, Math.max(field.min, number))
                : field.default;
              input.value = next ?? '';
              if (next !== value) setOption(field.id, next);
            }} />;
        } else {
          const selected = field.values?.includes(value) ? value : field.default;
          control = <select className="field-input" value={selected}
            onChange={(event) => setOption(field.id, event.target.value)}>
            {field.values?.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
          </select>;
        }
        return (
          <label key={`${provider.id}:${field.id}`}
            className={field.type === 'boolean' ? 'chat-speech-toggle' : undefined} title={field.help}>
            {field.label}
            {control}
          </label>
        );
      })}
    </div>
  );
}

function ChatComposer({
  canChat,
  speechPayload,
  interruptOwn,
  setInterruptOwn,
  onOpenSpeechSettings,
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
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const { value: chatSettings } = useSettingsNamespace('chat');
  const [speak, setSpeak] = useState(true);
  const { navigateHistory, resetHistoryNavigation } = useChatMessageHistoryNavigation();
  const ttsPayload = speak ? speechPayload : null;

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
        style={{ color: chatSettings.textColor ?? DEFAULT_CHAT_TEXT_COLOR }}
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
      <ChatColorPicker disabled={!canChat} className="chat-composer-color" />
      <button
        type="submit"
        disabled={!canChat || sending}
        className="button-dark chat-composer-send disabled:opacity-50"
      >
        {sending ? '...' : 'Send'}
      </button>
      {speechPayload && (
        <div className="chat-composer-tts">
          <label className="flex items-center gap-1 text-xs text-slate-300">
            <input type="checkbox" checked={speak} onChange={(event) => setSpeak(event.target.checked)} />
            Speak
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-300">
            <input type="checkbox" checked={interruptOwn} onChange={(event) => setInterruptOwn(event.target.checked)} />
            Interrupt own speech
          </label>
          <button type="button" className="button-dark text-xs" onClick={onOpenSpeechSettings}>
            TTS settings
          </button>
        </div>
      )}
    </form>
  );
}

const MemoizedChatMessageList = memo(ChatMessageList);
const MemoizedChatComposer = memo(ChatComposer);

// Kept as its own component so only the button, not the whole panel,
// subscribes to the high-churn timeline context.
function ShowHiddenToggle() {
  const { showHidden } = useChatTimeline();
  const { setShowHidden } = useChatActions();
  return (
    <button
      type="button"
      className="button-dark text-xs"
      onClick={() => setShowHidden((shown) => !shown)}
    >
      {showHidden ? 'Hide hidden' : 'Show hidden'}
    </button>
  );
}

export default function ChatPanel({
  hideInput = false,
  hideSpectatorNotice = false,
  fillHeight = false,
  allowSpectatorInput = false,
  title = 'Chat and speech',
  minimal = false,
  inputTarget = 'panel',
  defaultHeight = null,
  resizable = false,
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { canChat, ttsSupported } = useChatComposerSessionState(allowSpectatorInput);
  const speech = useChatSpeechSettings();
  const effectiveHideInput = minimal || hideInput;
  const showSettings = settingsOpen && !effectiveHideInput && ttsSupported && Boolean(speech.payload);
  const effectiveTitle = minimal ? '' : title;

  return (
    <CardFrame
      title={effectiveTitle}
      actions={<ShowHiddenToggle />}
      hideHeader={minimal || !effectiveTitle}
      fillHeight={fillHeight}
      bodyClassName="relative text-base"
      resizable={resizable ? { bottom: true } : false}
      resizableKey={resizable ? 'chat' : null}
      minHeight={120}
      defaultHeight={defaultHeight}
    >
      <div
        className={`space-y-0.5 ${fillHeight ? 'flex min-h-0 flex-1 flex-col' : ''}`}
      >
        <MemoizedChatMessageList fillHeight={fillHeight} />
        {!effectiveHideInput && (
          <MemoizedChatComposer
            canChat={canChat}
            hideSpectatorNotice={hideSpectatorNotice}
            inputTarget={inputTarget}
            speechPayload={ttsSupported ? speech.payload : null}
            interruptOwn={speech.interruptOwn}
            setInterruptOwn={speech.setInterruptOwn}
            onOpenSpeechSettings={() => setSettingsOpen(true)}
          />
        )}
      </div>
      {showSettings && (
        <CardFrame
          title="Speech settings"
          className="chat-speech-card"
          bodyClassName="chat-speech-card-body"
          actions={
            <button type="button" className="button-dark text-xs" onClick={() => setSettingsOpen(false)}>
              Close
            </button>
          }
        >
          <SpeechSettings {...speech} />
        </CardFrame>
      )}
    </CardFrame>
  );
}
