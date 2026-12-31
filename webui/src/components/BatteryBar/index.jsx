// Battery Bar
// Purpose: Defines the Battery Bar module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import React from 'react';
import './styles.css';
import { WARN_DISPLAY_PERCENT } from '../../lib/battery.js';

const WARN_FLASH_MS = 1600;
const URGENT_FLASH_MS = 800;

function classNames(...values) {
  return values.filter(Boolean).join(' ');
}

// Fills its positioned parent; callers draw their own labels on top.
function BatteryBar({ visual }) {
  const available = Boolean(visual?.available);
  const percent = available ? Math.max(0, Math.min(100, visual.percentDisplay ?? 0)) : 0;
  const warnPercent = (available ? visual.warnDisplayPercent : null) ?? WARN_DISPLAY_PERCENT;
  const isUrgent = available && Boolean(visual.urgentActive);
  const isWarn = available && Boolean(visual.warnActive);
  const isLow = isUrgent || isWarn;
  const animationDuration = isUrgent ? `${URGENT_FLASH_MS}ms` : isWarn ? `${WARN_FLASH_MS}ms` : undefined;

  return (
    <div className={classNames('absolute inset-0 pointer-events-none', available && 'w-full')}>
      <div className={classNames('absolute inset-0', isLow ? 'bg-red-900/35' : 'bg-slate-900/35', isUrgent && 'battery-urgent-flash')} />
      {available ? (
        <div
          className={classNames(
            'absolute left-0 top-0 bottom-0 transition-[width,height]',
            isLow ? 'bg-red-500/45' : 'bg-emerald-500/45',
            isUrgent && 'battery-urgent-flash',
          )}
          style={{ width: `${percent}%`, animationDuration }}
        />
      ) : null}
      <div
        className={classNames('absolute z-10 top-0 bottom-0 w-[2px] bg-black/70', isWarn && !isUrgent && 'battery-tick-warn')}
        style={{ left: `${warnPercent}%` }}
      />
    </div>
  );
}

export default React.memo(BatteryBar);
