import useDefaultNickname from '../hooks/useDefaultNickname.js';
import useUserIdentitySync from '../hooks/useUserIdentitySync.js';
import { useSpectatorMode } from '../hooks/useSpectatorMode.js';
import { useSessionSelector } from '../context/SessionContext.jsx';
import NetworkHealth from './NetworkHealth.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { DEFAULT_PAGE_THEME_KEY, usePageThemeClass } from '../themes/index.js';

import SpectatorSettings from '../components/SpectatorSettings/index.jsx';
import { useSettingsNamespace } from '../settings/index.js';

const windows = [5, 15, 30];
const options = windows.map(minutes => ({ key: String(minutes), label: minutes + ' minutes' }));

export default function NetworkPage() {
  const socket = useSocket();
  const { value, save } = useSettingsNamespace('networkPage', { minutes: 30 });
  const minutes = windows.includes(value.minutes) ? value.minutes : 30;
  useDefaultNickname();
  useUserIdentitySync();
  const ready = useSpectatorMode();
  const lockdown = useSessionSelector(state => state.session?.mode === 'lockdown');
  const allowed = useSessionSelector(state => state.session?.bandwidthSavings?.canUseExternalSpectatorAccess !== false);
  const theme = usePageThemeClass(DEFAULT_PAGE_THEME_KEY);
  return <main className={theme + ' min-h-screen text-slate-100'}>
    {lockdown ? <p>Spectating is disabled during lockdown.</p>
      : !allowed ? <p>Spectator access is restricted on this server.</p>
      : ready ? <><NetworkHealth socket={socket} minutes={minutes} />
        <SpectatorSettings options={options} preferences={Object.fromEntries(windows.map(n => [n, n === minutes]))}
          onToggle={(key, checked) => { if (checked) save({ minutes: Number(key) }); }} /></>
      : <p>Connecting to spectator mode…</p>}
  </main>;
}
