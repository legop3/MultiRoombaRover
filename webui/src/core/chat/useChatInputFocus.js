// Chat Input Focus
// Purpose: Knows which chat boxes are on screen, so the chat key focuses the right one.
import { useCallback, useRef, useState } from 'react';

export default function useChatInputFocus() {
  const [isChatFocused, setIsChatFocused] = useState(false);
  const panelInputRef = useRef(null);
  const hudInputRef = useRef(null);
  const overlayInputRef = useRef(null);

  const registerInputRef = useCallback((el, options = {}) => {
    const target = options?.target === 'overlay' ? 'overlay' : options?.target === 'hud' ? 'hud' : 'panel';
    /*
      Fullscreen surfaces such as PTZ need chat-key focus while they are mounted
      without stealing the normal HUD ref permanently. Keep overlay chat as a
      separate highest-priority slot so unmounting the portal only clears the
      overlay target and leaves the driver HUD/panel refs intact.
    */
    if (target === 'overlay') {
      overlayInputRef.current = el;
      return;
    }
    if (target === 'hud') {
      hudInputRef.current = el;
    } else {
      panelInputRef.current = el;
    }
  }, []);

  const focusChat = useCallback(() => {
    setIsChatFocused(true);
    (overlayInputRef.current || hudInputRef.current || panelInputRef.current)?.focus();
  }, []);

  const blurChat = useCallback(() => {
    setIsChatFocused(false);
    overlayInputRef.current?.blur();
    hudInputRef.current?.blur();
    panelInputRef.current?.blur();
  }, []);

  const onInputFocus = useCallback(() => setIsChatFocused(true), []);
  const onInputBlur = useCallback(() => setIsChatFocused(false), []);

  return { isChatFocused, registerInputRef, focusChat, blurChat, onInputFocus, onInputBlur };
}
