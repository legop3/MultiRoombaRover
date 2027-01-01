// Chat Sender
// Purpose: Sends chat messages and remembers the accepted ones for ArrowUp recall.
import { useCallback } from 'react';
import { trackAnalyticsEvent } from '../analytics/index.js';
import { DEFAULT_CHAT_TEXT_COLOR } from '../settings/namespaces.js';

const CHAT_HISTORY_LIMIT = 10;
const CHAT_HISTORY_ENTRY_LIMIT = 200;

export default function useChatSender({ socket, profileImageUrl, chatSettings, saveChatSettings }) {
  const textColor = chatSettings?.textColor ?? DEFAULT_CHAT_TEXT_COLOR;
  const profileImage = String(profileImageUrl || '').trim();

  return useCallback(
    (text, tts = null) =>
      new Promise((resolve, reject) => {
        const payload = { text, tts, colors: { textColor } };
        if (profileImage) payload.profileImage = profileImage;
        socket.emit('chat:send', payload, (resp = {}) => {
          if (resp.error) {
            reject(new Error(resp.error));
          } else {
            /*
              Count successful chat sends without forwarding chat text. The
              centralized analytics session identity adds aggregate role and
              assignment context without attaching message text or nickname.
            */
            trackAnalyticsEvent('chat_send', {
              hasTts: Boolean(tts),
              length: typeof text === 'string' ? text.trim().length : 0,
            });

            /*
              Record only messages accepted by the server so ArrowUp never
              recalls a draft that failed to send. The settings subsystem uses
              one browser cookie for every namespace, so both the entry length
              and history count are deliberately bounded to leave room for the
              user's other persisted preferences.
            */
            const historyEntry = typeof text === 'string' ? text.slice(0, CHAT_HISTORY_ENTRY_LIMIT) : '';
            if (historyEntry) {
              saveChatSettings((current) => {
                const currentHistory = Array.isArray(current?.messageHistory) ? current.messageHistory : [];
                return {
                  ...(current || {}),
                  messageHistory: [...currentHistory.slice(-(CHAT_HISTORY_LIMIT - 1)), historyEntry],
                };
              });
            }
            resolve(resp);
          }
        });
      }),
    [profileImage, saveChatSettings, socket, textColor],
  );
}
