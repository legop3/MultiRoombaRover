// Hud Chat Input
// Purpose: The transient chat box shown over the driving view.
import { memo, useRef } from 'react';
import { useSessionSelector } from '../../core/session/SessionContext.jsx';
import useChatComposer from './useChatComposer.js';
import useChatSpeechSettings from './useChatSpeechSettings.js';
import useTtsSupported from './useTtsSupported.js';

function HudChatInput({ open, onOpenChange }) {
  const isSpectator = useSessionSelector((state) => state.session?.role === 'spectator');
  const { payload: speechPayload } = useChatSpeechSettings();
  const ttsSupported = useTtsSupported();
  const formRef = useRef(null);
  const { inputProps, sending, handleSend, stopTyping } = useChatComposer({
    target: 'hud',
    canChat: !isSpectator,
    ttsPayload: ttsSupported ? speechPayload : null,
    // Sending returns the HUD to its small corner icon.
    onSent: () => onOpenChange(false),
  });

  if (isSpectator) return null;

  const close = () => {
    onOpenChange(false);
    stopTyping();
  };

  return (
    <form
      ref={formRef}
      onSubmit={handleSend}
      className={`absolute left-1/2 top-1/2 z-70 flex w-[min(36rem,82%)] -translate-x-1/2 -translate-y-1/2 items-stretch gap-1 rounded-md border border-neutral-700 bg-neutral-900 p-1 transition-opacity duration-100 ${open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}
    >
      {/* The HUD composer is a physically larger instance of the normal chat-panel
          entry field, not a separately styled translucent overlay. */}
      <input
        {...inputProps}
        className="field-input h-12 min-w-0 flex-1 px-2 text-base text-slate-100 placeholder:text-slate-400 focus:outline-hidden"
        onFocus={(event) => {
          inputProps.onFocus(event);
          // The chat key focuses the always-mounted HUD input through ChatContext.
          // Opening from this focus event avoids a second keyboard listener and
          // preserves HUD-over-sidebar focus priority.
          onOpenChange(true);
        }}
        onBlur={(event) => {
          inputProps.onBlur(event);
          // Defer the containment check until focus has reached a submit or
          // close button; moving within the composer must not dismiss it.
          window.requestAnimationFrame(() => {
            if (!formRef.current?.contains(document.activeElement)) onOpenChange(false);
          });
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
            return;
          }
          inputProps.onKeyDown(event);
        }}
        tabIndex={!open ? -1 : undefined}
        placeholder="Type a message…"
      />
      <button
        type="submit"
        disabled={sending}
        className="button-dark min-h-12 shrink-0 px-4 text-base font-semibold disabled:opacity-50"
      >
        {sending ? '...' : 'Send'}
      </button>
      <button
        type="button"
        aria-label="Close chat"
        onClick={close}
        className="flex min-h-12 w-10 shrink-0 items-center justify-center rounded-sm border border-neutral-600 bg-neutral-800 text-xl leading-none text-slate-200 hover:bg-neutral-700 hover:text-white"
      >
        ×
      </button>
    </form>
  );
}

export default memo(HudChatInput);
