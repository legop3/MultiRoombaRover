// New-drive Chat Expansion
// Purpose: Keeps chat collapsed to a corner icon while reusing the established HUD composer behavior.
import { useCallback, useState } from 'react';
import { FaComment, FaMusic } from 'react-icons/fa';
import RoverMic from '../../audio/RoverMic/index.jsx';
import RoverAudioFile from '../../audio/RoverAudioFile.jsx';
import RoverSstv from '../../audio/RoverSstv.jsx';
import VipMidiBeeperCard from '../../vip/VipMidiBeeperCard/index.jsx';
import { useChatActions } from '../../../core/chat/chatContexts.js';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
import ControlHint from '../../../ui/ControlHint/index.jsx';
import HudChatInput from '../../chat/HudChatInput.jsx';
import KeyPill from '../../../ui/KeyPill.jsx';

export default function ChatExpansion({ podOpen, roverId }) {
  const role = useSessionSelector(state => state.session?.role);
  const permissions = useSessionSelector(state => state.session?.permissions);
  const speaker = useSessionSelector(state => state.session?.roster?.some(r => r.id === roverId && r.media?.audioPlayback?.enabled));
  const [music, setMusic] = useState(false);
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
      <div className={`absolute z-20 flex flex-col bg-black/60 ${podOpen ? 'bottom-34 right-0 rounded-tl-lg' : 'bottom-0 right-10 rounded-t-lg'}`}>
        {(permissions?.['rover.play-midi'] || (speaker && (permissions?.['rover.play-audio-file'] || permissions?.['rover.send-sstv']))) && <>
          <button type="button" className="pointer-events-auto flex h-8 items-center justify-center border-b border-white/20 text-white hover:bg-black/80" aria-label="Music" aria-expanded={music} onClick={() => setMusic(!music)}><FaMusic /></button>
          <div hidden={!music} className="pointer-events-auto absolute bottom-0 right-full max-h-[55vh] w-72 max-w-[70vw] overflow-y-auto rounded-l-lg space-y-1 bg-black/60 p-1">
            {permissions['rover.play-audio-file'] && speaker && <RoverAudioFile roverId={roverId} />}
            {permissions['rover.send-sstv'] && speaker && <RoverSstv roverId={roverId} />}
            {permissions['rover.play-midi'] && <VipMidiBeeperCard roverId={roverId} />}
          </div></>}
        {permissions?.['rover.transmit-microphone'] && speaker && <RoverMic key={roverId} roverId={roverId} />}
        {permissions?.['chat.send'] && <button
          type="button"
          aria-label={open ? 'Close chat' : 'Open chat'}
          aria-pressed={open}
          onClick={toggleChat}
          className="pointer-events-auto flex h-8 items-center justify-center gap-1 px-1.5 text-sm text-white transition hover:bg-black/80"
        >
          <FaComment aria-hidden="true" />
          <KeyPill label={<ControlHint actionId="chatFocus" />} />
        </button>}
      </div>

      {permissions?.['chat.send'] && <HudChatInput open={open} onOpenChange={setChatOpen} />}
    </>
  );
}
