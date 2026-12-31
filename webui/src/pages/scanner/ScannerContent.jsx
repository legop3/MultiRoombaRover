// Scanner Content
// Purpose: Provides the rover-facing IO page for the server-run barcode scanner system.
// Scope: Captures keyboard-style scanner input, emits raw scans, renders server state, and plays local beep/TTS output.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSocket } from '../../core/socket/SocketContext.jsx';
import { useSpectatorMode } from '../../features/session/useSpectatorMode.js';
import useDefaultNickname from '../../features/session/useDefaultNickname.js';
import useUserIdentitySync from '../../features/session/useUserIdentitySync.js';
import SocketConnectionPill from '../../features/session/SocketConnectionPill.jsx';
import { useSharedClock } from '../../hooks/useSharedClock.js';
import useSocketStateFeed from '../../hooks/useSocketStateFeed.js';
import { formatTimer, normalizeDisplaySections } from '../../features/activities/barcodeGames/gameDisplay.js';
import useBarcodeGameState from '../../features/activities/barcodeGames/useBarcodeGameState.js';
import useScannerSpeech from './useScannerSpeech.js';

const EMPTY_SCANNER_STATE = {
  beepAllowed: false,
  lastScan: null,
  registryError: null,
};

function normalizeScannerState(payload) {
  return { ...EMPTY_SCANNER_STATE, ...(payload && typeof payload === 'object' ? payload : {}) };
}

function playSubmitBeep() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;

  const audioContext = new AudioContextClass();
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const now = audioContext.currentTime;

  // The beep is deliberately short and loud because it confirms that the scan
  // computer submitted input. It is not tied to success; success/failure comes
  // back from the server as the large display text and spoken label.
  oscillator.type = 'square';
  oscillator.frequency.setValueAtTime(980, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.95, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.22);
  oscillator.onended = () => {
    audioContext.close().catch(() => {});
  };
}

export default function ScannerContent() {
  const socket = useSocket();
  const inputRef = useRef(null);
  const flashTimerRef = useRef(null);
  // The scan input path is intentionally independent from this display state, so
  // the page can beep/flash even if it missed a previous status broadcast.
  const { state: scannerState, connectionState: scannerConnectionState } = useSocketStateFeed({
    stateEvent: 'barcode:state',
    subscribeEvent: 'barcode:subscribe',
    normalize: normalizeScannerState,
  });
  const [scanAudioEvent, setScanAudioEvent] = useState(null);
  const [flashActive, setFlashActive] = useState(false);
  const { state: barcodeGameState, connectionState: barcodeGameConnectionState } = useBarcodeGameState();

  useDefaultNickname();
  useUserIdentitySync();
  useSpectatorMode();
  useScannerSpeech(scannerState.lastScan, scanAudioEvent);

  const focusInput = useCallback(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    focusInput();
  }, [focusInput]);

  useEffect(() => {
    return () => {
      window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  useEffect(() => {
    function handleScanAudio(payload = null) {
      setScanAudioEvent(payload && typeof payload === 'object' ? payload : null);
    }
    socket.on('barcode:scanAudio', handleScanAudio);
    return () => socket.off('barcode:scanAudio', handleScanAudio);
  }, [socket]);

  const submitScan = useCallback(() => {
    const code = String(inputRef.current?.value || '').trim();
    if (!code) {
      focusInput();
      return;
    }

    if (scannerState.beepAllowed) {
      // The flash is paired with the local submit beep so rovers get an
      // immediate visual confirmation that the scanner computer accepted input.
      // It is intentionally not a success indicator; the server result still
      // arrives separately as the resolved text and spoken label.
      window.clearTimeout(flashTimerRef.current);
      setFlashActive(true);
      flashTimerRef.current = window.setTimeout(() => {
        setFlashActive(false);
      }, 120);
      playSubmitBeep();
    }

    // The page intentionally sends only raw scanner text. The server reloads
    // the barcode registry, resolves labels/types, applies access policy, and
    // broadcasts the display state back to every scanner page.
    socket.emit('barcode:scan', { code }, () => {});
    inputRef.current.value = '';
    focusInput();
  }, [focusInput, scannerState.beepAllowed, socket]);

  const lastScan = scannerState.lastScan;
  const activeGame = barcodeGameState.activeGame;
  const display = activeGame?.display || {};
  const timerEndsAt = display.timer?.endsAt;
  const now = useSharedClock(500, Number.isFinite(timerEndsAt));
  const timerText = formatTimer(timerEndsAt, now);
  const showGameDisplay = activeGame?.status && activeGame.status !== 'idle';
  // Idle game state is useful for the Activities panel, but the scanner page's
  // normal job is still showing the resolved barcode text. Only active lifecycle
  // states take over the large rover-facing display.
  const title = showGameDisplay ? display.title || activeGame?.title || 'Barcode games' : lastScan?.label || 'Waiting';
  const label = showGameDisplay ? display.primary || '' : '';
  const secondary = showGameDisplay ? display.secondary || '' : '';
  const displaySections = showGameDisplay ? normalizeDisplaySections(display.sections).slice(0, 3) : [];
  const participants = Array.isArray(barcodeGameState.participants) ? barcodeGameState.participants : [];
  const syncMessage = !scannerConnectionState.connected
    ? 'scanner offline'
    : scannerConnectionState.stale || barcodeGameConnectionState.stale
      ? 'syncing'
      : '';

  return (
    <main
      className={`flex min-h-screen cursor-default flex-col items-center justify-center overflow-hidden px-6 text-center ${
        flashActive ? 'bg-white text-black' : 'bg-black text-white'
      }`}
      onClick={focusInput}
    >
      <input
        ref={inputRef}
        aria-label="barcode scanner input"
        className="absolute left-0 top-0 h-px w-px opacity-0"
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          submitScan();
        }}
      />
      <section className="flex min-h-screen w-full items-center justify-center">
        <div className="flex max-w-full flex-col items-center gap-[3vh]">
          <h1 className="max-w-full wrap-break-word text-[17vw] font-black leading-none tracking-normal">
            {title}
          </h1>
          <p className="max-w-full wrap-break-word text-[6vw] font-bold leading-tight tracking-normal">
            {label}
          </p>
          {secondary ? (
            <p className="max-w-full wrap-break-word text-[4vw] font-bold leading-tight tracking-normal">
              {secondary}
            </p>
          ) : null}
          {displaySections.length ? (
            <div className="flex max-w-full flex-col items-center gap-[1vh]">
              {displaySections.map((section, sectionIndex) => (
                <div key={`${section.title || 'section'}-${sectionIndex}`} className="max-w-full">
                  {section.title ? (
                    <p className="text-[2.6vw] font-bold leading-tight tracking-normal opacity-80">
                      {section.title}
                    </p>
                  ) : null}
                  <div className="flex max-w-full flex-col items-center gap-[0.4vh]">
                    {section.items.slice(0, 8).map((item, itemIndex) => (
                      <p
                        key={`${item.text}-${itemIndex}`}
                        className={`max-w-full wrap-break-word text-[3.1vw] leading-tight tracking-normal ${
                          item.status === 'active'
                            ? 'font-black'
                            : item.status === 'complete'
                              ? 'font-semibold opacity-45'
                              : 'font-bold opacity-85'
                        }`}
                      >
                        {item.text}
                      </p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          {timerText ? (
            <p className="font-mono text-[7vw] font-black leading-none tracking-normal">
              {timerText}
            </p>
          ) : null}
          {participants.length ? (
            <p className="max-w-full truncate text-[3vw] font-semibold leading-tight tracking-normal">
              {participants.map((participant) => participant.nickname || participant.roverId).filter(Boolean).join(' / ')}
            </p>
          ) : null}
        </div>
      </section>
      {syncMessage ? (
        <div className="absolute bottom-4 left-4 text-left text-[2.5vw] font-bold leading-none tracking-normal opacity-80 md:text-xl">
          {syncMessage}
        </div>
      ) : null}
      <SocketConnectionPill />
    </main>
  );
}
