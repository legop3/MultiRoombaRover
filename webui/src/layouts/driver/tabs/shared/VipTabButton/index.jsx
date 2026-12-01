// Driver VIP Tab Button
// Purpose: Keeps verification and active-audio status identical across every driver layout.
import { Tab } from '../../../../../components/Tabs/index.jsx';
import { useControlSelector } from '../../../../../controls/index.js';
import { useSessionSelector } from '../../../../../context/SessionContext.jsx';
import { useSettingsNamespace } from '../../../../../settings/index.js';

export default function VipTabButton({ compact = false }) {
  const isVerified = useSessionSelector((state) => Boolean(state.session?.isVerified));
  const ownRoverId = useSessionSelector((state) => String(state.session?.assignment?.roverId || '').trim());
  const micConnected = useSessionSelector((state) => state.session?.roverMics?.[ownRoverId] === 'connected');
  const filePlaying = useSessionSelector((state) => Boolean(state.session?.roverFiles?.[ownRoverId]));
  const pttActive = useControlSelector((control) => Boolean(control.state.mic?.pttActive));
  const { value: micSettings } = useSettingsNamespace('roverMic', { openMicEnabled: false });
  const micActive = isVerified && micConnected && (micSettings?.openMicEnabled || pttActive);
  const dotSizeClass = compact ? 'h-1.5 w-1.5' : 'h-3 w-3';
  const gapClass = compact ? 'gap-0.5' : 'gap-2';

  return (
    <Tab id="vip" highlight={micActive ? 'pink' : filePlaying ? 'green' : 'none'}>
      <span className={`inline-flex items-center ${gapClass}`}>
        <span>VIP</span>
        <span
          className={`inline-block rounded-full ${dotSizeClass} ${isVerified ? 'bg-emerald-400' : 'bg-red-600'}`}
          aria-hidden="true"
          title={isVerified ? 'Verified' : 'Not verified'}
        />
      </span>
    </Tab>
  );
}
