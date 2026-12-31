// Chat Panel
// Purpose: Renders the chat transcript, nickname editor, message composer, and optional TTS controls.
// Scope: Keeps timeline updates isolated from controlled form inputs so incoming chat activity does not
// force the composer DOM to re-commit while a user is simply watching or driving.
import { memo, useState } from 'react';
import { useChatActions, useChatTimeline } from '../../../core/chat/chatContexts.js';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
import useChatSpeechSettings from '../useChatSpeechSettings.js';
import useTtsSupported from '../useTtsSupported.js';
import CardFrame from '../../../ui/CardFrame.jsx';
import ChatMessageList from './ChatMessageList.jsx';
import ChatComposer from './ChatComposer.jsx';
import SpeechSettings from './SpeechSettings.jsx';
import './styles.css';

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
  hideSpectatorNotice = false,
  fillHeight = false,
  allowSpectatorInput = false,
  title = 'Chat and speech',
  minimal = false,
  defaultHeight = null,
  resizable = false,
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isSpectator = useSessionSelector((state) => state.session?.role === 'spectator');
  const canChat = !isSpectator || allowSpectatorInput;
  const ttsSupported = useTtsSupported();
  const speech = useChatSpeechSettings();
  const showSettings = settingsOpen && !minimal && ttsSupported && Boolean(speech.payload);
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
        {!minimal && (
          <MemoizedChatComposer
            canChat={canChat}
            hideSpectatorNotice={hideSpectatorNotice}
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
