import { useSessionSelector } from '../context/SessionContext.jsx';
import { useControlHintLabel } from './ControlHint/useControlHintLabel.js';
import KeyPill from './KeyPill.jsx';

export default function RoverMicHint({ className = '' }) {
  const verified = useSessionSelector(state => Boolean(state.session?.isVerified || state.session?.role === 'admin' || state.session?.role === 'lockdown'));
  const binding = useControlHintLabel('micPtt');
  if (!verified || !binding) return null;
  return (
    <div className={`surface-muted flex items-center justify-between gap-0.5 whitespace-nowrap text-xs text-slate-200 ${className}`}>
      <span>Mic push to talk</span>
      <KeyPill label={binding} />
    </div>
  );
}
