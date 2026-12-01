// Chat Message Actions
// Purpose: Reusable overlay container + button styling for chat-message actions.
// Scope: Any button rendered inside ChatMessageActions looks the same; drop in
// ChatMessageAction children (tools toggle, expand, future actions).

// Shared button styling; `props` passes through onClick/disabled/title/etc.
export function ChatMessageAction({ children, className = '', ...props }) {
  return (
    <button
      type="button"
      className={`shrink-0 rounded-sm border border-slate-600/80 bg-slate-800/80 px-1 py-px text-[0.65rem] text-slate-200 hover:bg-slate-700 ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

// Bottom-right corner overlay; renders above message content and is not clipped
// by the message's height clamp (clamping happens on an inner sibling).
export function ChatMessageActions({ children, className = '' }) {
  return (
    <div className={`absolute bottom-0.5 right-0.5 z-10 flex items-center gap-1 ${className}`}>
      {children}
    </div>
  );
}

export default ChatMessageActions;
