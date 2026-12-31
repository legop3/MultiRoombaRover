// Pod Metrics
// Purpose: Small readouts for the power and computer panel.
import { createElement } from 'react';
import { FaWifi } from 'react-icons/fa';

export function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function clampPercent(value) {
  const number = finite(value);
  return number == null ? 0 : Math.max(0, Math.min(100, number));
}

export function formatMemoryUsage(totalKb, availableKb, usedPercent) {
  const total = finite(totalKb);
  const available = finite(availableKb);
  const percent = finite(usedPercent);
  if (total == null || available == null || percent == null) return percent == null ? '--' : `${Math.round(percent)}%`;

  const used = Math.max(0, total - available);
  const useGigabytes = total >= 1024 * 1024;
  const divisor = useGigabytes ? 1024 * 1024 : 1024;
  const decimals = useGigabytes ? 1 : 0;
  const unit = useGigabytes ? 'GB' : 'MB';
  return `${Math.round(percent)}% · ${(used / divisor).toFixed(decimals)}/${(total / divisor).toFixed(decimals)} ${unit}`;
}

export function MetricRow({ icon, label, value, percent, iconClass, fillClass }) {
  return (
    <div className="min-w-0" title={label}>
      <div className="flex items-center gap-1">
        {createElement(icon, { className: `shrink-0 text-[0.65rem] ${iconClass}`, 'aria-hidden': true })}
        <span className="min-w-0 flex-1 truncate text-[0.62rem] leading-none text-slate-200">{label}</span>
        <strong className="shrink-0 text-[0.62rem] leading-none text-white">{value}</strong>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-700">
        <div className={`h-full rounded-full ${fillClass}`} style={{ width: `${clampPercent(percent)}%` }} />
      </div>
    </div>
  );
}

export function WifiTile({ signal, ssid }) {
  const bars = signal == null ? 0 : signal >= -55 ? 4 : signal >= -65 ? 3 : signal >= -75 ? 2 : 1;
  const tone = signal == null ? 'bg-slate-600' : signal < -80 ? 'bg-red-400' : signal < -70 ? 'bg-amber-400' : 'bg-emerald-400';
  return (
    <div className="min-w-0" title="Wi-Fi signal strength">
      <div className="flex items-center gap-1">
        <FaWifi className={`text-[0.65rem] ${signal == null ? 'text-slate-400' : 'text-emerald-300'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-[0.62rem] leading-none text-slate-200">Wi-Fi signal</span>
        <strong className="shrink-0 text-[0.62rem] leading-none text-white">{signal == null ? '--' : `${Math.round(signal)} dBm`}</strong>
      </div>
      <div className="mt-1 truncate text-[0.68rem] font-semibold leading-none text-white">Wi-Fi: {ssid || '--'}</div>
      <div className="mt-1 flex h-2 items-end gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4].map((bar) => (
          <span key={bar} className={`flex-1 rounded-xs ${bar <= bars ? tone : 'bg-slate-700'}`} style={{ height: `${25 * bar}%` }} />
        ))}
      </div>
    </div>
  );
}

export function SpeedTile({ icon, label, value, colorClass }) {
  return (
    <div className="flex min-w-0 items-center gap-1" title={label}>
      {createElement(icon, { className: colorClass, 'aria-hidden': true })}
      <span className="min-w-0 flex-1 truncate text-[0.62rem] leading-none text-slate-200">{label}</span>
      <strong className="shrink-0 text-[0.62rem] leading-none text-white">{value}</strong>
    </div>
  );
}
