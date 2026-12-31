// Analytics Reporter
// Purpose: Publishes page/session context to the optional runtime analytics
// adapter. Scope: observes route, layout, nickname, role, verification, and
// rover assignment without owning any analytics vendor implementation.
import { useEffect, useMemo, useRef } from 'react';
import { useSessionSelector } from '../session/SessionContext.jsx';
import { useSettingsNamespace } from '../settings/index.js';
import { identifyAnalyticsSession } from './index.js';
import useLayoutMode from '../../hooks/useLayoutMode.js';

export default function AnalyticsReporter() {
  const layout = useLayoutMode();
  const { value: profile } = useSettingsNamespace('profile', { nickname: '' });
  const session = useSessionSelector((state) => state.session);
  const previousIdentityRef = useRef('');
  const nickname = String(profile?.nickname || session?.nickname || '').trim();
  const roverId = String(session?.assignment?.roverId || '').trim();
  const role = String(session?.role || '').trim();

  const identity = useMemo(
    () => ({
      layout,
      hasNickname: Boolean(nickname),
      roverId,
      assignedRover: Boolean(roverId),
      role,
    }),
    [layout, nickname, role, roverId],
  );

  useEffect(() => {
    const serialized = JSON.stringify(identity);
    if (previousIdentityRef.current === serialized) return;
    previousIdentityRef.current = serialized;

    /*
      Session properties describe durable segmentation dimensions. Route is
      intentionally absent because Umami attaches the current URL to pageviews
      and events automatically, and nickname is reduced to a non-identifying
      boolean so aggregate analytics does not store user-entered names.
    */
    identifyAnalyticsSession(identity);
  }, [identity]);

  return null;
}
