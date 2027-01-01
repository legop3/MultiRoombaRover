// Admin Tab
// Purpose: Sign-in, administration and low-level rover diagnostics.
import { useControlActions, useControlSelector } from '../../core/controls/index.js';
import CardFrame from '../../ui/CardFrame.jsx';
import AdminPanel from '../admin/AdminPanel/index.jsx';
import AuthPanel from '../admin/AuthPanel.jsx';
import OvercurrentLimiterPanel from './OvercurrentLimiterPanel.jsx';
import SessionSnapshot from './SessionSnapshot.jsx';
import SocketLogPanel from './SocketLogPanel.jsx';

const OI_COMMANDS = [
  { key: 'start', label: 'Start OI' },
  { key: 'safe', label: 'Safe' },
  { key: 'full', label: 'Full' },
  { key: 'passive', label: 'Passive' },
  { key: 'dock', label: 'Dock' },
];

const SENSOR_STREAM_BUTTONS = [
  { key: 'start', label: 'Enable stream', enable: true },
  { key: 'stop', label: 'Disable stream', enable: false },
];

export default function AdminTab() {
  const canControl = useControlSelector((control) => Boolean(control.state.roverId));
  const { sendOiCommand, setSensorStream } = useControlActions();

  return (
    <div className="space-y-0.5">
      <CardFrame title="Manual OI commands" bodyClassName="space-y-0.5 text-sm">
        <div className="flex flex-wrap gap-0.5">
          {OI_COMMANDS.map((command) => (
            <button
              key={command.key}
              type="button"
              onClick={() => sendOiCommand(command.key)}
              disabled={!canControl}
              className="button-dark text-xs disabled:opacity-30"
            >
              {command.label}
            </button>
          ))}
        </div>
      </CardFrame>
      <AuthPanel />
      <AdminPanel />
      <CardFrame title="Sensor stream" bodyClassName="space-y-0.5 text-sm">
        <div className="flex gap-0.5">
          {SENSOR_STREAM_BUTTONS.map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => setSensorStream(btn.enable)}
              disabled={!canControl}
              className="flex-1 button-dark text-xs disabled:opacity-30"
            >
              {btn.label}
            </button>
          ))}
        </div>
        {!canControl && <p className="text-xs text-slate-500">Assign a rover to toggle streams.</p>}
      </CardFrame>
      <OvercurrentLimiterPanel />
      <SessionSnapshot />
      <SocketLogPanel />
    </div>
  );
}
