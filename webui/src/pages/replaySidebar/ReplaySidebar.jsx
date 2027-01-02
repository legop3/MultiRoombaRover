// Replay Sidebar
// Purpose: The title, drivers and chat shown beside a replay video, built from the same components as the live UI.
import ChatMessageRow from '../../features/chat/ChatMessageRow/index.jsx';
import RoverLabel from '../../features/rovers/RoverLabel.jsx';
import BatteryBar from '../../ui/BatteryBar/index.jsx';
import { buildBatteryVisual } from '../../ui/BatteryBar/battery.js';
import CardFrame from '../../ui/CardFrame.jsx';

function DriverRow({ driver }) {
  const battery = buildBatteryVisual({ batteryState: driver.batteryState });
  return (
    <div className="surface relative flex items-center gap-0.5 overflow-hidden text-sm">
      <BatteryBar visual={battery} />
      <span className="relative min-w-0 flex-1 truncate font-semibold">{driver.nickname}</span>
      <RoverLabel name={driver.roverName} colors={driver.roverColors} className="relative shrink-0 text-xs" />
      <span className="relative shrink-0 text-xs">{battery.available ? `${battery.percentDisplay}%` : '--'}</span>
    </div>
  );
}

export default function ReplaySidebar({ title, drivers, chat }) {
  return (
    <div className="flex h-screen flex-col gap-0.5 overflow-hidden bg-black p-0.5">
      <CardFrame title={title} className="shrink-0" headerClassName="wrap-anywhere" />
      <CardFrame title="Drivers" className="shrink-0" bodyClassName="space-y-0.5 p-0.5">
        {drivers.length
          ? drivers.map((driver) => <DriverRow key={driver.roverId} driver={driver} />)
          : <p className="text-sm text-slate-400">No active drivers</p>}
      </CardFrame>
      <div className="min-h-0 flex-1">
        <CardFrame title="Chat" fillHeight bodyClassName="justify-end gap-0.5 overflow-hidden p-0.5">
          {chat.length
            ? chat.map((message) => (
              <div key={message.id} className="shrink-0">
                <ChatMessageRow message={message} showEmbeds={false} />
              </div>
            ))
            : <p className="mb-auto text-sm text-slate-400">No recent chat</p>}
        </CardFrame>
      </div>
    </div>
  );
}
