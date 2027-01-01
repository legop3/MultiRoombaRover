// Chat Composer
// Purpose: The message input row with nickname, colour and speech switches.
import { memo, useState } from 'react';
import useChatComposer from '../useChatComposer.js';
import ChatColorPicker from '../ChatColorPicker.jsx';
import NicknameForm from '../../community/NicknameForm.jsx';

const MemoizedNicknameForm = memo(NicknameForm);

export default function ChatComposer({
  canChat,
  speechPayload,
  interruptOwn,
  setInterruptOwn,
  onOpenSpeechSettings,
  hideSpectatorNotice = false,
}) {
  const [speak, setSpeak] = useState(true);
  const { inputProps, sending, handleSend } = useChatComposer({
    target: 'panel',
    canChat,
    ttsPayload: speak ? speechPayload : null,
  });

  // The composer class owns the responsive row behavior in CSS. A container
  // query is used instead of JavaScript so the layout responds to the actual
  // panel width, which matters because this component appears in sidebars and
  // mobile layouts that do not map cleanly to viewport breakpoints.
  return (
    <form className="chat-composer" onSubmit={handleSend}>
      <div className="chat-composer-nickname">
        <MemoizedNicknameForm compact />
      </div>
      <input
        {...inputProps}
        className="field-input chat-composer-input"
        placeholder={canChat ? 'Type a message…' : hideSpectatorNotice ? '' : 'Spectators cannot chat'}
      />
      <ChatColorPicker disabled={!canChat} className="chat-composer-color" />
      <button
        type="submit"
        disabled={!canChat || sending}
        className="button-dark chat-composer-send disabled:opacity-50"
      >
        {sending ? '...' : 'Send'}
      </button>
      {speechPayload && (
        <div className="chat-composer-tts">
          <label className="flex items-center gap-1 text-xs text-slate-300">
            <input type="checkbox" checked={speak} onChange={(event) => setSpeak(event.target.checked)} />
            Speak
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-300">
            <input type="checkbox" checked={interruptOwn} onChange={(event) => setInterruptOwn(event.target.checked)} />
            Interrupt own speech
          </label>
          <button type="button" className="button-dark text-xs" onClick={onOpenSpeechSettings}>
            TTS settings
          </button>
        </div>
      )}
    </form>
  );
}
