import { useState } from 'react';
import { useSessionActions } from '../../core/session/SessionContext.jsx';
import { useSettingsNamespace } from '../../core/settings/index.js';
import { COOKIE_KEY_REGEX } from './constants.js';
import VipIdentityCard from './VipIdentityCard.jsx';
import VipProfileImageCard from './VipProfileImageCard.jsx';

export default function UserProfileOptions() {
  const { identifySession } = useSessionActions();
  const { value: identity, save: saveIdentity } = useSettingsNamespace('identity', { cookieUserId: '' });
  const { value: profile } = useSettingsNamespace('profile', { nickname: '' });
  const nickname = profile?.nickname;
  const [message,setMessage] = useState('');
  const applyIdentityKey = async (nextRaw) => {
    const next = String(nextRaw || '').trim().toLowerCase();
    if (!next) {
      throw new Error('Identity key required.');
    }
    if (!COOKIE_KEY_REGEX.test(next)) {
      throw new Error('Identity key must match format: cu_ + 32 lowercase hex chars.');
    }
    saveIdentity((current) => ({ ...(current || {}), cookieUserId: next }));
    await identifySession({ cookieUserId: next, nickname });
    return next;
  };

  return <><VipProfileImageCard fullWidth onMessage={setMessage} />
    <VipIdentityCard currentStoredKey={identity?.cookieUserId || ''} applyIdentityKey={applyIdentityKey} onMessage={setMessage} fullWidth />
    {message && <p role="status">{message}</p>}</>;
}
