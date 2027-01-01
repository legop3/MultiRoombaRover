// Chat Contexts
// Purpose: Splits chat into separate subscriptions so a new message only re-renders what shows messages.
import { createContext, useContext } from 'react';

const CHAT_TIMELINE_DEFAULT = {
  messages: [],
  typing: [],
  showHidden: false,
};

const CHAT_ACTIONS_DEFAULT = {
  sendMessage: async () => {},
  focusChat: () => {},
  blurChat: () => {},
  registerInputRef: () => {},
  onInputFocus: () => {},
  onInputBlur: () => {},
  setTypingActive: () => {},
  setShowHidden: () => {},
};

const CHAT_FOCUS_DEFAULT = {
  isChatFocused: false,
  selfSocketId: null,
};

const CHAT_HISTORY_DEFAULT = {
  messageHistory: [],
};

// Chat messages and typing indicators are the highest-churn chat data. Keeping
// them in their own context lets transcript components update without forcing
// controlled composer inputs to re-render and re-commit unchanged attributes.
export const ChatTimelineContext = createContext(CHAT_TIMELINE_DEFAULT);

// Actions are intentionally separate from timeline state. Consumers such as the
// HUD composer only need stable command functions, so subscribing them to the
// message array would recreate the performance issue this provider is avoiding.
export const ChatActionsContext = createContext(CHAT_ACTIONS_DEFAULT);

// Focus state is used by keyboard input capture. It changes for input focus and
// blur events, but it should not be tied to incoming chat traffic either.
export const ChatFocusContext = createContext(CHAT_FOCUS_DEFAULT);

// Sent-message history has its own subscription because it changes only when
// this browser successfully posts a message. Keeping it separate prevents the
// transcript and focus consumers from re-rendering when the persisted history
// changes, while still giving every mounted composer one shared history source.
export const ChatHistoryContext = createContext(CHAT_HISTORY_DEFAULT);

export function useChatTimeline() {
  const ctx = useContext(ChatTimelineContext);
  if (!ctx) {
    throw new Error('useChatTimeline must be used inside ChatProvider');
  }
  return ctx;
}

export function useChatActions() {
  const ctx = useContext(ChatActionsContext);
  if (!ctx) {
    throw new Error('useChatActions must be used inside ChatProvider');
  }
  return ctx;
}

export function useChatFocus() {
  const ctx = useContext(ChatFocusContext);
  if (!ctx) {
    throw new Error('useChatFocus must be used inside ChatProvider');
  }
  return ctx;
}

export function useChatHistory() {
  const ctx = useContext(ChatHistoryContext);
  if (!ctx) {
    throw new Error('useChatHistory must be used inside ChatProvider');
  }
  return ctx;
}
