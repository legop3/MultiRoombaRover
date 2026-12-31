// Hud Chat Input
// Purpose: Defines the Hud Chat Input module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { memo, useMemo, useRef, useState } from 'react';
import { useChatActions } from '../../../context/ChatContext.jsx';
import { useSettingsNamespace } from '../../../settings/index.js';
import { DEFAULT_CHAT_TEXT_COLOR } from '../../../settings/namespaces.js';
import { useSessionSelector } from '../../../context/SessionContext.jsx';
import useChatSpeechSettings from '../../../hooks/useChatSpeechSettings.js';
import useChatMessageHistoryNavigation from '../../../hooks/useChatMessageHistoryNavigation.js';

function HudChatInput({ open, onOpenChange }) {
  const role = useSessionSelector((state) => state.session?.role || null);
  const operatingMode = useSessionSelector((state) => state.session?.operatingMode || 'rover');
  const currentRoverId = useSessionSelector((state) => state.session?.assignment?.roverId || null);
  const roverRoster = useSessionSelector((state) => state.session?.roster || []);
  const ptz = useSessionSelector((state) => state.session?.ptzCamera || null);
  const { sendMessage, onInputFocus, onInputBlur, blurChat, registerInputRef, setTypingActive } = useChatActions();
  const { payload: speechPayload } = useChatSpeechSettings();
  const { value: chatSettings } = useSettingsNamespace('chat');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const formRef = useRef(null);
  const { navigateHistory, resetHistoryNavigation } = useChatMessageHistoryNavigation();
  const canChat = role !== 'spectator';
  const hideHudChat = role === 'spectator';
  const rover = useMemo(
    () => roverRoster.find((entry) => String(entry.id) === String(currentRoverId)) || null,
    [currentRoverId, roverRoster],
  );
  const ptzTtsSupported = Boolean(
    operatingMode === 'ptz' &&
      ptz?.audio?.enabled &&
      (ptz?.turn?.ownsControl || ptz?.turn?.turnsAhead > 0),
  );
  const ttsSupported = Boolean(rover?.media?.audioPlayback?.enabled || ptzTtsSupported);
  const ttsPayload = ttsSupported ? speechPayload : null;
  const containerClass = `absolute left-1/2 top-1/2 z-70 flex w-[min(36rem,82%)] -translate-x-1/2 -translate-y-1/2 items-stretch gap-1 rounded-md border border-neutral-700 bg-neutral-900 p-1 transition-opacity duration-100 ${open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`;
  // The HUD composer is a physically larger instance of the normal chat-panel
  // entry field, not a separately styled translucent overlay.
  const inputClass = 'field-input h-12 min-w-0 flex-1 px-2 text-base text-slate-100 placeholder:text-slate-400 focus:outline-hidden';
  const buttonClass = 'button-dark min-h-12 shrink-0 px-4 text-base font-semibold disabled:opacity-50';

  async function handleSend(event) {
    event.preventDefault();
    if (!canChat) return;
    const clean = draft.trim();
    if (!clean) return;
    setSending(true);
    try {
      await sendMessage(clean, ttsPayload);
      setDraft('');
      resetHistoryNavigation();
      blurChat();
      setTypingActive(false);
      // The composer is intentionally transient. Sending returns the HUD to its
      // small corner icon.
      onOpenChange(false);
    } catch (err) {
      alert(err.message);
    } finally {
      setSending(false);
    }
  }

  if (hideHudChat) return null;

  return (
    <form ref={formRef} onSubmit={handleSend} className={containerClass}>
      <input
        className={inputClass}
        style={{ color: chatSettings.textColor ?? DEFAULT_CHAT_TEXT_COLOR }}
        value={draft}
        onChange={(event) => {
          const next = event.target.value;
          // Keep HUD navigation independent from the panel's cursor even
          // though both inputs read the same persisted message collection.
          resetHistoryNavigation();
          setDraft(next);
          setTypingActive(Boolean(next.trim()));
        }}
        onFocus={(event) => {
          onInputFocus(event);
          setTypingActive(Boolean(draft.trim()));
          // The chat key focuses the always-mounted HUD input through ChatContext.
          // Opening from this focus event avoids a second keyboard listener and
          // preserves HUD-over-sidebar focus priority.
          onOpenChange(true);
        }}
        onBlur={(event) => {
          onInputBlur(event);
          setTypingActive(false);
          // Defer the containment check until focus has reached a submit or
          // close button; moving within the composer must not dismiss it.
          window.requestAnimationFrame(() => {
            if (!formRef.current?.contains(document.activeElement)) {
              onOpenChange(false);
            }
          });
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onOpenChange(false);
            blurChat();
            setTypingActive(false);
            return;
          }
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
        ref={(el) => registerInputRef(el, { target: 'hud' })}
        tabIndex={!open ? -1 : undefined}
        placeholder={canChat ? 'Type a message…' : 'Spectator'}
        disabled={!canChat}
      />
      <button type="submit" disabled={!canChat || sending} className={buttonClass}>
        {sending ? '...' : 'Send'}
      </button>
      <button
        type="button"
        aria-label="Close chat"
        onClick={() => {
          onOpenChange(false);
          blurChat();
          setTypingActive(false);
        }}
        className="flex min-h-12 w-10 shrink-0 items-center justify-center rounded-sm border border-neutral-600 bg-neutral-800 text-xl leading-none text-slate-200 hover:bg-neutral-700 hover:text-white"
      >
        ×
      </button>
    </form>
  );
}

export default memo(HudChatInput);
