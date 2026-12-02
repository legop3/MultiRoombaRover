// New-drive Chat Expansion
// Purpose: Keeps chat collapsed to a corner icon while reusing the established HUD composer behavior.
import { useCallback, useState } from 'react';
import { FaComment, FaMicrophone } from 'react-icons/fa';
import { useLayout } from '../../../../layouts/LayoutContext.jsx';
import { useChatActions } from '../../../../context/ChatContext.jsx';
import { useSessionSelector } from '../../../../context/SessionContext.jsx';
import ControlHint from '../../../ControlHint/index.jsx';
import { useControlHintLabel } from '../../../ControlHint/useControlHintLabel.js';
import HudChatInput from '../../HudChatInput/index.jsx';
import KeyPill from '../../../KeyPill.jsx';

export default function ChatExpansion({ podOpen }) {
  const layout = useLayout();
  const role = useSessionSelector((state) => state.session?.role || null);
  const micAvailable = useSessionSelector(({ session }) =>
    Boolean((session?.isVerified || session?.role === 'admin' || session?.role === 'lockdown') &&
      session?.roster?.some(rover => rover.id === session.assignment?.roverId && rover.media?.audioPlayback?.enabled)),
  );
  const micBinding = useControlHintLabel('micPtt');
  const { blurChat, focusChat } = useChatActions();
  const [open, setOpen] = useState(false);

  const setChatOpen = useCallback((nextOpen) => {
    const next = Boolean(nextOpen);
    setOpen(next);
    if (!next) blurChat();
  }, [blurChat]);

  const toggleChat = useCallback(() => {
    if (open) {
      setChatOpen(false);
      return;
    }

    setOpen(true);
    /* HudChatInput remains mounted while visually collapsed, so the existing
       ChatContext HUD ref is ready immediately. Waiting one animation frame lets
       the opening presentation commit before the browser paints the focus ring. */
    window.requestAnimationFrame(focusChat);
  }, [focusChat, open, setChatOpen]);

  // Spectators use the sidebar transcript but cannot send through the legacy HUD
  // composer, so hiding this expansion avoids presenting an inert control.
  if (role === 'spectator') return null;

  return (
    <>
      <div className={`absolute z-20 flex flex-col overflow-hidden bg-black/60 ${podOpen ? 'bottom-34 right-0 rounded-tl-lg' : 'bottom-0 right-10 rounded-t-lg'}`}>
        {layout === 'desktop' && micAvailable && micBinding && (
          <div role="group" aria-label={`Mic push to talk: ${micBinding}`} title="Mic push to talk"
            className="flex h-8 items-center justify-center gap-1 border-b border-white/20 px-1.5 text-sm text-white">
            <FaMicrophone aria-hidden="true" />
            <KeyPill label={micBinding} />
          </div>
        )}
        <button
          type="button"
          aria-label={open ? 'Close chat' : 'Open chat'}
          aria-pressed={open}
          onClick={toggleChat}
          className="pointer-events-auto flex h-8 items-center justify-center gap-1 px-1.5 text-sm text-white transition hover:bg-black/80"
        >
          <FaComment aria-hidden="true" />
          <KeyPill label={<ControlHint actionId="chatFocus" />} />
        </button>
      </div>

      <HudChatInput variant="newdrive" open={open} onOpenChange={setChatOpen} />
    </>
  );
}
