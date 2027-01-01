// User Options Tab
// Purpose: Lays out the per-browser preferences: profile, theme, video, driving, audio and connection.
import { useSettingsNamespace } from '../../core/settings/index.js';
import { useSocket } from '../../core/socket/SocketContext.jsx';
import { VIDEO_FILTERS, normalizeVideoFilter } from '../../lib/videoFilters.js';
import CardFrame from '../../ui/CardFrame.jsx';
import ControlHint from '../../ui/ControlHint/index.jsx';
import KeyPill from '../../ui/KeyPill.jsx';
import UserProfileOptions from '../vip/UserProfileOptions.jsx';
import AudioSettings from './AudioSettings.jsx';
import { CheckboxSetting, RangeSetting, SettingHelp, SettingRow } from './SettingFields.jsx';
import ThemeSettings from './ThemeSettings.jsx';

const UI_SCALE_OPTIONS = [100, 90, 80, 70, 60];

function reconnectSocketWithTransport(socket, transport) {
  if (!socket?.io?.opts) return;
  /*
    Socket.IO reads its manager options when reconnecting. Keep this mutation in
    one helper instead of inside the component body so the settings handler only
    expresses the user-facing action: save preference, then reconnect.
  */
  socket.io.opts.transports = transport === 'polling' ? ['polling'] : ['websocket', 'polling'];
  socket.disconnect();
  socket.connect();
}

export default function UserOptionsTab() {
  const socket = useSocket();
  const { value: pageSettings, save: savePageSettings } = useSettingsNamespace('page');
  const { value: videoSettings, save: saveVideoSettings } = useSettingsNamespace('video');

  const handleTransportChange = (event) => {
    const next = event.target.value;
    savePageSettings({ connectionTransport: next });
    reconnectSocketWithTransport(socket, next);
  };

  return (
    <>
      <UserProfileOptions />
      {/* The normal two-column settings page returns at the width where two
          useful cards actually fit. The former 48rem threshold was unreachable
          in the old driver pane and incorrectly made its fallback permanent. */}
      <div className="flex flex-col gap-1.5 @[28rem]:grid @[28rem]:grid-cols-2">
        <ThemeSettings />
        <CardFrame title="Display" bodyClassName="space-y-1 p-1 text-sm">
          {/* A dropdown avoids the control resizing under the pointer, as a live slider would. */}
          <SettingRow>
            <span className="font-semibold text-white">UI scale</span>
            <select
              value={pageSettings.uiScale}
              onChange={(event) => savePageSettings({ uiScale: Number(event.target.value) })}
              className="field-input min-w-28 px-1 py-0.5 text-sm"
            >
              {UI_SCALE_OPTIONS.map((scale) => (
                <option key={scale} value={scale}>
                  {scale}%
                </option>
              ))}
            </select>
          </SettingRow>
        </CardFrame>
        <CardFrame title="Video" bodyClassName="space-y-1 p-1 text-sm">
          {/* The dropdown mirrors the other Page settings controls and writes through the
              existing cookie-backed settings provider, so the choice survives reloads without
              adding rover-side state. */}
          <SettingRow>
            <span className="font-semibold text-white">Rover video filter</span>
            <select
              value={normalizeVideoFilter(videoSettings.colorFilter)}
              onChange={(event) => saveVideoSettings({ colorFilter: normalizeVideoFilter(event.target.value) })}
              className="field-input min-w-28 px-1 py-0.5 text-sm"
            >
              {VIDEO_FILTERS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingHelp>
            {/* Use the live keymap value here instead of hardcoding the default key because
                this shortcut is user-configurable in the Keybindings tab. */}
            <span className="inline-flex flex-wrap items-center gap-1">
              <span>Use</span>
              <KeyPill label={<ControlHint actionId="videoFilterCycle" />} />
              <span>to cycle filters. Applies only to rover camera pixels; HUD overlays stay full color.</span>
            </span>
          </SettingHelp>
        </CardFrame>
        <CardFrame title="Mobile controls" bodyClassName="space-y-1 p-1 text-sm">
          <CheckboxSetting
            label="Swap control columns (put joystick on the left)"
            checked={Boolean(pageSettings.swapMobileControlColumns)}
            onChange={(checked) => savePageSettings({ swapMobileControlColumns: checked })}
          />
        </CardFrame>
        <CardFrame title="Driving" bodyClassName="space-y-1 p-1 text-sm">
          <RangeSetting
            label="Undocking speed"
            min={1}
            max={500}
            step={1}
            value={pageSettings.undockSpeed ?? 500}
            displayValue={pageSettings.undockSpeed == null ? 'Max' : `${pageSettings.undockSpeed} mm/s`}
            onChange={(event) => {
              const speed = Number(event.target.value);
              savePageSettings({ undockSpeed: speed === 500 ? null : speed });
            }}
          />
        </CardFrame>
        <AudioSettings />
        <CardFrame title="Connection" bodyClassName="space-y-1 p-1 text-sm">
          <SettingRow>
            <span className="font-semibold text-white">Transport</span>
            <select
              value={pageSettings.connectionTransport}
              onChange={handleTransportChange}
              className="field-input min-w-28 px-1 py-0.5 text-sm"
            >
              <option value="websocket">WebSocket</option>
              <option value="polling">Polling</option>
            </select>
          </SettingRow>
          <SettingHelp>Switching reconnects your session.</SettingHelp>
        </CardFrame>
        <CardFrame title="Inter-instance" bodyClassName="space-y-1 p-1 text-sm">
          <CheckboxSetting
            label="Transfer settings when opening external servers"
            checked={pageSettings.interInstanceTransferSettings !== false}
            onChange={(checked) => savePageSettings({ interInstanceTransferSettings: checked })}
          />
          <SettingHelp>
            Sends this browser's saved identity and page settings to the destination server automatically.
          </SettingHelp>
        </CardFrame>
      </div>
    </>
  );
}
