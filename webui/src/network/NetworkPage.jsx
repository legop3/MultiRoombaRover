import { useEffect, useRef } from 'react';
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
const options = [
  ...windows.map(minutes => ({ key: String(minutes), label: minutes + ' minutes' })),
  { key: 'soundDrop', label: 'Connection drop sound' },
  { key: 'soundLimit', label: 'Upload limit sound' },
];

export default function NetworkPage() {
  const socket = useSocket();
  const { value, save } = useSettingsNamespace('networkPage', { minutes: 30 });
  const minutes = windows.includes(value.minutes) ? value.minutes : 30;
  const audio = useRef(null);
  function enableAudio() {
    if (!window.AudioContext) return;
    audio.current ??= new AudioContext();
    void audio.current.resume().catch(() => {});
  }
  useEffect(() => {
    if (!value.soundDrop && !value.soundLimit) return;
    window.addEventListener('pointerdown', enableAudio, { once: true });
    return () => window.removeEventListener('pointerdown', enableAudio);
  }, [value.soundDrop, value.soundLimit]);
  useEffect(() => () => { void audio.current?.close(); audio.current = null; }, []);
  function playAlert(kind) {
    if (!value[kind] || audio.current?.state !== 'running') return;
    const ctx = audio.current;
    const tone = ctx.createOscillator(), volume = ctx.createGain();
    tone.frequency.value = kind === 'soundDrop' ? 740 : 440;
    tone.frequency.exponentialRampToValueAtTime(kind === 'soundDrop' ? 370 : 660, ctx.currentTime + .25);
    volume.gain.setValueAtTime(.08, ctx.currentTime);
    volume.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .35);
    tone.connect(volume).connect(ctx.destination);
    tone.start();
    tone.stop(ctx.currentTime + .36);
  }
  useDefaultNickname();
  useUserIdentitySync();
  const ready = useSpectatorMode();
  const lockdown = useSessionSelector(state => state.session?.mode === 'lockdown');
  const allowed = useSessionSelector(state => state.session?.bandwidthSavings?.canUseExternalSpectatorAccess !== false);
  const theme = usePageThemeClass(DEFAULT_PAGE_THEME_KEY);
  return <main className={theme + ' min-h-screen text-slate-100'}>
    {lockdown ? <p>Spectating is disabled during lockdown.</p>
      : !allowed ? <p>Spectator access is restricted on this server.</p>
      : ready ? <><NetworkHealth socket={socket} minutes={minutes} onAlert={playAlert} />
        <SpectatorSettings options={options} preferences={{ ...Object.fromEntries(windows.map(n => [n, n === minutes])), soundDrop: !!value.soundDrop, soundLimit: !!value.soundLimit }}
          onToggle={(key, checked) => { if (windows.includes(Number(key))) {
              if (checked) save({ minutes: Number(key) });
            } else {
              if (checked) enableAudio();
              save({ [key]: checked });
            } }} /></>
      : <p>Connecting to spectator mode…</p>}
  </main>;
}
