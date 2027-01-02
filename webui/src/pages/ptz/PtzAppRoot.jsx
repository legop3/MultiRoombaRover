// Dedicated PTZ Route Root
// Purpose: Mounts the PTZ controller as a real page with the same shared input
// and identity systems used by the driver page.
// Scope: Mounts input/identity providers; the page owns session entry and layouts.
import RoomAudioPlayer from '../../features/audio/RoomAudioPlayer.jsx';
import AlertFeed from '../../features/alerts/AlertFeed/index.jsx';
import SocketConnectionPill from '../../features/session/SocketConnectionPill.jsx';
import { LayoutProvider } from '../../core/LayoutContext.jsx';
import PtzControllerPage from './PtzControllerPage.jsx';
import {
  ControlSystemProvider,
  GamepadInputManager,
  KeyboardInputManager,
} from '../../core/controls/index.js';
import useDefaultNickname from '../../features/session/useDefaultNickname.js';
import useIncomingInterInstanceTransfer from '../../features/instances/useIncomingInterInstanceTransfer.js';
import useLayoutMode from '../../hooks/useLayoutMode.js';
import useUserIdentitySync from '../../features/session/useUserIdentitySync.js';

function PtzRouteContent() {
  const layout = useLayoutMode();

  useDefaultNickname();
  useIncomingInterInstanceTransfer();
  useUserIdentitySync({ identitySurface: 'ptz' });

  return (
    <ControlSystemProvider>
      <RoomAudioPlayer />
      <KeyboardInputManager />
      <GamepadInputManager />
      <LayoutProvider layout={layout}>
        <PtzControllerPage />
      </LayoutProvider>
      <AlertFeed showReplays />
      <SocketConnectionPill />
    </ControlSystemProvider>
  );
}

export default function PtzAppRoot() {
  return <PtzRouteContent />;
}
