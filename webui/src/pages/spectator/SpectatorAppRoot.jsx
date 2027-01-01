// Entry component of the spectator page.
import RoomAudioPlayer from '../../features/audio/RoomAudioPlayer.jsx';
import SpectatorContent from './SpectatorContent.jsx';

export default function SpectatorAppRoot() {
  return (
    <>
      <RoomAudioPlayer />
      <SpectatorContent />
    </>
  );
}
