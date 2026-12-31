// Scanner Speech Hook
// Purpose: Plays the server's spoken scan labels on the scanner computer.
// Scope: Playback only; the server's shared TTS service owns the voice and sends only the newest scan.
import { useEffect } from 'react';
import { useSocket } from '../../core/socket/SocketContext.jsx';

export default function useScannerSpeech() {
  const socket = useSocket();

  useEffect(() => {
    let player = null;
    let objectUrl = '';

    function stop() {
      player?.pause();
      player = null;
      // Releasing each clip keeps a long-running scanner page from accumulating audio.
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
    }

    function handleScanAudio({ audio } = {}) {
      stop();
      if (!audio) return;
      objectUrl = URL.createObjectURL(new Blob([audio], { type: 'audio/wav' }));
      player = new Audio(objectUrl);
      player.play().catch((error) => {
        // A newer clip replacing this one also rejects play(); that is expected.
        if (error.name !== 'AbortError') console.warn('Scanner speech playback failed', error);
      });
    }

    socket.on('barcode:scanAudio', handleScanAudio);
    return () => {
      socket.off('barcode:scanAudio', handleScanAudio);
      stop();
    };
  }, [socket]);
}
