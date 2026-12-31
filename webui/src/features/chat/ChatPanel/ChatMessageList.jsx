// Chat Message List
// Purpose: The scrolling transcript, kept pinned to the newest message unless the user scrolls up.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useChatTimeline } from '../../../core/chat/chatContexts.js';
import ChatMessageRow from '../ChatMessageRow/index.jsx';

// How close (px) to the bottom counts as "pinned"; small slack avoids
// unpinning on rounding noise from sub-pixel/scaled layouts.
const STICK_TO_BOTTOM_PX = 4;

export default function ChatMessageList({ fillHeight = false }) {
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
