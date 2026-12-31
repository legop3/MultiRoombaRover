// Row of room cameras, chat and users under the rover videos.
import RoomCameraPanel from '../../../features/video/RoomCameraPanel.jsx';

export default function SecondaryRow() {
  return (
    <RoomCameraPanel
      defaultOrientation="horizontal"
      hideLayoutToggle
      hideHeader
      panelId="spectator-secondary"
    />
  );
}
