// Text and battery formatting for the mini page.
import { buildBatteryVisual } from '../../ui/BatteryBar/battery.js';

export function formatDriverLabel({ roverId, session }) {
  const turn = session?.roster?.find((rover) => String(rover.id) === String(roverId))?.turn;
  const driver = turn?.queue?.find((entry) => entry.socketId === turn.currentId);
  const label = driver?.name || 'No driver';
  return label;
}

export function getBatteryVisual({ rover, frame }) {
  const charge = frame?.sensors?.batteryChargeMah ?? null;
  const config = rover?.battery ?? null;
  return buildBatteryVisual({ batteryState: rover?.batteryState ?? null, charge, config });
}
