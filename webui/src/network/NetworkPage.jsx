import useDefaultNickname from '../hooks/useDefaultNickname.js';
import useUserIdentitySync from '../hooks/useUserIdentitySync.js';
import { useSpectatorMode } from '../hooks/useSpectatorMode.js';
import { useSessionSelector } from '../context/SessionContext.jsx';
import NetworkHealth from './NetworkHealth.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { DEFAULT_PAGE_THEME_KEY, usePageThemeClass } from '../themes/index.js';

export default function NetworkPage() {
  const socket = useSocket();
  useDefaultNickname();
  useUserIdentitySync();
  const ready = useSpectatorMode();
  const lockdown = useSessionSelector(state => state.session?.mode === 'lockdown');
  const allowed = useSessionSelector(state => state.session?.bandwidthSavings?.canUseExternalSpectatorAccess !== false);
  const theme = usePageThemeClass(DEFAULT_PAGE_THEME_KEY);
  return <main className={theme + ' min-h-screen p-1 text-slate-100'}>
    {lockdown ? <p>Spectating is disabled during lockdown.</p>
      : !allowed ? <p>Spectator access is restricted on this server.</p>
      : ready ? <NetworkHealth socket={socket} spectator />
      : <p>Connecting to spectator mode…</p>}
  </main>;
}
