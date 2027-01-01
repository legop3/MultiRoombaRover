// Chat Composer Hook
// Purpose: Owns the draft, sending, typing indicator and message history of one chat input.
// Scope: The chat panel and the HUD each hold their own instance, so their drafts stay independent.
import { useState } from 'react';
import { useChatActions } from '../../core/chat/chatContexts.js';
import { useSettingsNamespace } from '../../core/settings/index.js';
import { DEFAULT_CHAT_TEXT_COLOR } from '../../core/settings/namespaces.js';
import useChatMessageHistoryNavigation from './useChatMessageHistoryNavigation.js';

export default function useChatComposer({ target, canChat, ttsPayload, onSent }) {
  const { sendMessage, registerInputRef, onInputFocus, onInputBlur, blurChat, setTypingActive } = useChatActions();
  const { value: chatSettings } = useSettingsNamespace('chat');
  const { navigateHistory, resetHistoryNavigation } = useChatMessageHistoryNavigation();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const stopTyping = () => {
    blurChat();
    setTypingActive(false);
  };

  const handleSend = async (event) => {
    event.preventDefault();
    if (!canChat) return;
    // The input is a single line, so typing "\n" is how users ask for a line
    // break in the delivered message.
    const clean = draft.replace(/\\n/g, '\n').trim();
    if (!clean) return;

    setSending(true);
    try {
      await sendMessage(clean, ttsPayload);
      setDraft('');
      resetHistoryNavigation();
      stopTyping();
      onSent?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setSending(false);
    }
  };

  const inputProps = {
    ref: (el) => registerInputRef(el, { target }),
    style: { color: chatSettings.textColor ?? DEFAULT_CHAT_TEXT_COLOR },
    value: draft,
    disabled: !canChat,
    onChange: (event) => {
      const next = event.target.value;
      // A direct edit starts a fresh history traversal. This prevents an old
      // ArrowDown position from overwriting text the user just typed.
      resetHistoryNavigation();
      setDraft(next);
      setTypingActive(Boolean(next.trim()));
    },
    onFocus: (event) => {
      onInputFocus(event);
      setTypingActive(Boolean(draft.trim()));
    },
    onBlur: (event) => {
      onInputBlur(event);
      setTypingActive(false);
    },
    onKeyDown: (event) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const recalledDraft = navigateHistory(event.key === 'ArrowUp' ? 'previous' : 'next', draft);
        if (recalledDraft === null) return;
        event.preventDefault();
        setDraft(recalledDraft);
        setTypingActive(Boolean(recalledDraft.trim()));
      } else if (event.key === 'Enter' && !draft.trim()) {
        event.preventDefault();
        stopTyping();
      }
    },
  };

  return { inputProps, sending, handleSend, stopTyping };
}
