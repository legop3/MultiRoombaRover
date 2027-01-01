// Chat Context Provider
// Purpose: Joins the chat feed, typing indicators, sending and input focus, and publishes each as its own context.
import { useMemo } from 'react';
import { useSocket } from '../socket/SocketContext.jsx';
import { useSessionActions, useSessionSelector } from '../session/SessionContext.jsx';
import { useSettingsNamespace } from '../settings/index.js';
import { ChatTimelineContext, ChatActionsContext, ChatFocusContext, ChatHistoryContext } from './chatContexts.js';
import useChatFeed from './useChatFeed.js';
import useChatInputFocus from './useChatInputFocus.js';
import useChatSender from './useChatSender.js';
import useTypingIndicators from './useTypingIndicators.js';

export function ChatProvider({ children }) {
  const socket = useSocket();
  const selfSocketId = useSessionSelector((state) => state.session?.socketId);
  const { pushAlert } = useSessionActions();
  const { value: profileSettings } = useSettingsNamespace('profile');
  const { value: chatSettings, save: saveChatSettings } = useSettingsNamespace('chat');
  const { messages, showHidden, setShowHidden } = useChatFeed({ socket, selfSocketId, pushAlert });
  const { typing, setTypingActive } = useTypingIndicators({ socket, selfSocketId, pushAlert });
  const {
    isChatFocused,
    registerInputRef,
    focusChat,
    blurChat,
    onInputFocus,
    onInputBlur,
  } = useChatInputFocus();
  const sendMessage = useChatSender({
    socket,
    profileImageUrl: profileSettings?.profileImageUrl,
    chatSettings,
    saveChatSettings,
  });

  // Each published value is memoized independently so React only wakes the
  // consumers attached to the slice that actually changed.
  const timelineValue = useMemo(
    () => ({
      messages,
      typing,
      showHidden,
    }),
    [messages, typing, showHidden],
  );

  const actionsValue = useMemo(
    () => ({
      sendMessage,
      focusChat,
      blurChat,
      registerInputRef,
      onInputFocus,
      onInputBlur,
      setTypingActive,
      setShowHidden,
    }),
    [blurChat, focusChat, onInputBlur, onInputFocus, registerInputRef, sendMessage, setShowHidden, setTypingActive],
  );

  const focusValue = useMemo(
    () => ({
      isChatFocused,
      selfSocketId: selfSocketId || null,
    }),
    [isChatFocused, selfSocketId],
  );

  const historyValue = useMemo(
    () => ({
      // Treat malformed or hand-edited cookie data as an empty history. This
      // keeps keyboard navigation safe without mutating unrelated settings.
      messageHistory: Array.isArray(chatSettings?.messageHistory) ? chatSettings.messageHistory : [],
    }),
    [chatSettings],
  );

  return (
    // Nesting the focused providers keeps the public provider API unchanged for
    // callers while giving individual consumers smaller subscriptions.
    <ChatTimelineContext.Provider value={timelineValue}>
      <ChatActionsContext.Provider value={actionsValue}>
        <ChatFocusContext.Provider value={focusValue}>
          <ChatHistoryContext.Provider value={historyValue}>
            {children}
          </ChatHistoryContext.Provider>
        </ChatFocusContext.Provider>
      </ChatActionsContext.Provider>
    </ChatTimelineContext.Provider>
  );
}
