// Touch push-to-talk button for the rover speaker.
import { useCallback, useEffect, useRef } from 'react';
import { FaMicrophone } from 'react-icons/fa';
import { useControlActions, useControlSelector } from '../../../core/controls/index.js';
import useCanControlRover from '../../../core/controls/useCanControlRover.js';
import MobileAuxButton from './MobileAuxButton.jsx';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';

export default function MobileMicButton({ roverId }) {
  const { setMicPttActive } = useControlActions();
  const canControl = useCanControlRover(roverId);
  const allowed = useSessionSelector(({ connected, session }) => connected && Boolean(
    session?.role === 'admin' || session?.role === 'lockdown' || (session?.permissions?.['rover.transmit-microphone'] && canControl)
  ));
  const live = useSessionSelector(({ session }) => session?.roverMics?.[roverId] === 'connected');
  const held = useControlSelector(control => control.state.mic?.touchRoverId === roverId);
  const pressed = useRef(false);

  const release = useCallback(() => {
    if (!pressed.current) return;
    pressed.current = false;
    setMicPttActive(false, roverId);
  }, [roverId, setMicPttActive]);

  useEffect(() => {
    if (!allowed) release();
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('blur', release);
      release();
    };
  }, [allowed, release]);

  if (!allowed) return null;
  return (
    <div className="h-7 min-w-0 shrink-0">
      <MobileAuxButton id="rover-mic" label="Mic"
        ariaLabel={held ? (live ? 'Mic live' : 'Connecting mic') : 'Hold to talk'}
        icon={FaMicrophone} color={held ? (live ? 'border-pink-300 bg-pink-700' : 'border-amber-300 bg-amber-900') : 'border-slate-400 bg-slate-700'}
        onPress={() => {
          pressed.current = true;
          setMicPttActive(true, roverId);
        }}
        onRelease={release} />
    </div>
  );
}
