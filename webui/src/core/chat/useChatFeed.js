// Chat Feed
// Purpose: Keeps the newest chat messages and announces the ones other people send.
import { useCallback, useEffect, useRef, useState } from 'react';
import messageSound from '../../assets/message.mp3';
import useAlertVolume from '../../hooks/useAlertVolume.js';

export default function useChatFeed({ socket, selfSocketId, pushAlert }) {
  const [messages, setMessages] = useState([]);
  // Hidden (bot-to-bot) messages are dropped on receipt unless the user opts in,
  // so they never take up slots in the bounded message buffer.
  const [showHidden, setShowHidden] = useState(false);
  const showHiddenRef = useRef(false);
  showHiddenRef.current = showHidden;
  const audioRef = useRef(null);
  const effectiveAlertVolume = useAlertVolume();

  useEffect(() => {
    audioRef.current = new Audio(messageSound);
    audioRef.current.volume = effectiveAlertVolume;
    audioRef.current.load();
  }, [effectiveAlertVolume]);

  const playSound = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = effectiveAlertVolume;
    audio.currentTime = 0;
    audio.play().catch(() => {});
  }, [effectiveAlertVolume]);

  useEffect(() => {
    function handleMessage(payload = {}) {
      if (payload?.hidden === true) {
        if (showHiddenRef.current) setMessages((prev) => [...prev.slice(-99), payload]);
        return;
      }
      setMessages((prev) => [...prev.slice(-99), payload]);
      if (payload?.socketId && selfSocketId && payload.socketId === selfSocketId) {
        return;
      }
      playSound();
      pushAlert?.({
        kind: 'chat',
        payload,
        id: `chat-${payload.id || Math.random().toString(36).slice(2)}`,
        receivedAt: Date.now(),
      });
    }
    socket.on('chat:message', handleMessage);
    return () => {
      socket.off('chat:message', handleMessage);
    };
  }, [playSound, pushAlert, selfSocketId, socket]);

  useEffect(() => {
    function handleInit(payload = []) {
      if (!Array.isArray(payload)) return;
      if (!showHiddenRef.current) payload = payload.filter((entry) => entry?.hidden !== true);
      setMessages((prev) => {
        if (prev.length === 0) {
          return payload.slice(-100);
        }
        const seen = new Set(payload.map((entry) => entry?.id));
        const merged = [...payload, ...prev.filter((entry) => entry?.id && !seen.has(entry.id))];
        return merged.slice(-100);
      });
    }
    socket.on('chat:init', handleInit);
    return () => {
      socket.off('chat:init', handleInit);
    };
  }, [socket]);

  return { messages, showHidden, setShowHidden };
}
