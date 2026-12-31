// Neato Card
// Purpose: Shows the Neato robovac's state and lets people start, dock and locate it.
// Scope: Keeps Neato state display and commands together because each button's availability depends on the same shared robot telemetry.
import { useState } from 'react';
import { useSessionActions, useSessionSelector } from '../../core/session/SessionContext.jsx';
import CardFrame from '../../ui/CardFrame.jsx';
import { isFeatureEnabled } from '../../lib/features.js';
import { statusToneClass } from '../../lib/colors.js';

function normalizeState(value) {
  return String(value || '').trim();
}

function displayRawState(value) {
  // Only substitute a placeholder when Home Assistant supplied no value at all.
  // Otherwise preserve the complete string so the status panel is a faithful
  // view of BrainSlug output, including identifiers unknown to this frontend.
  if (value == null || value === '') return '--';
  return String(value);
}

function StatusTile({ label, value, tone = 'muted', hideLabel = false }) {
  return (
    <div className={`rounded-md px-1 py-0.75 text-center ${statusToneClass(tone)}`}>
      {!hideLabel ? <div className="text-[0.72rem] opacity-90">{label}</div> : null}
      <div className="text-sm font-semibold" title={String(value || '')}>
        {value}
      </div>
    </div>
  );
}

const LARGE_BUTTON = 'px-1 py-1 text-base';
const SMALL_BUTTON = 'w-full px-1 py-0.5 text-xs';
// `control` names the availability flag the server reports for each action.
const MAIN_ACTIONS = [
  { control: 'start', action: 'neatoStart', label: 'Start cleaning', busyLabel: 'Starting...', tone: 'border-sky-300 bg-emerald-600 text-white hover:border-sky-500 hover:bg-emerald-500' },
  { control: 'sendHome', action: 'neatoSendHome', label: 'Send to dock', busyLabel: 'Sending...', tone: 'border-sky-300 bg-sky-600 text-white hover:border-sky-500 hover:bg-sky-500' },
];
const EXTRA_ACTIONS = [
  { control: 'locate', action: 'neatoLocate', label: 'Play sound', busyLabel: 'Playing...', tone: 'border-sky-300 bg-fuchsia-600 text-white hover:border-sky-500 hover:bg-fuchsia-500' },
  { control: 'clearErrors', action: 'neatoClearErrors', label: 'Clear errors', busyLabel: 'Clearing...', tone: 'border-sky-300 bg-amber-500 text-slate-900 hover:border-sky-500 hover:bg-amber-400' },
  { control: 'powerCycle', action: 'neatoPowerCycle', label: 'Power cycle', busyLabel: 'Cycling...', tone: 'border-rose-300 bg-rose-600 text-white hover:border-rose-500 hover:bg-rose-500' },
];

function RawStatus({ label, value }) {
  return (
    <div className="rounded-md bg-slate-800 px-1 py-0.5">
      <div className="text-[0.72rem] text-slate-300">{label}</div>
      <div className="font-mono text-sm text-slate-100 break-all">{displayRawState(value)}</div>
    </div>
  );
}

export default function NeatoCard() {
  const enabled = useSessionSelector((state) => isFeatureEnabled(state, 'neato'));

  /*
    Neato support is optional hardware surfaced through Home Assistant. Keeping
    the feature gate in this card avoids scattered checks in each route layout.
  */
  if (!enabled) return null;

  return <NeatoCardContent />;
}

function NeatoCardContent() {
  /*
    Neato is a standalone public activity card. It owns its session selector and
    command actions so callers do not need to know the socket event names or
    keep a parallel list of Neato props in every tab layout.
  */
  const neato = useSessionSelector((state) => state.session?.neato || null);
  const actions = useSessionActions();
  const [working, setWorking] = useState('');

  const configured = Boolean(neato?.configured);
  const connected = Boolean(neato?.enabled && neato?.connected);
  const docked = Boolean(neato?.telemetry?.extPowerPresent);
  const charging = Boolean(neato?.telemetry?.chargingActive);

  const battery = neato?.telemetry?.batteryPercent;
  const batteryLabel = Number.isFinite(battery) ? `${battery}%` : '--';
  const voltage = neato?.telemetry?.batteryVoltage;
  const voltageLabel = Number.isFinite(voltage) ? `${voltage.toFixed(2)} V` : '--';

  const controls = neato?.controls || {};
  const usable = (control) => configured && connected && Boolean(controls[control]?.available);
  const navigationMode = controls?.navigationMode || {};
  const navigationModeValue = normalizeState(navigationMode.value);
  const navigationModeOptions = Array.isArray(navigationMode.options) ? navigationMode.options : [];

  const missingControls = [...MAIN_ACTIONS, ...EXTRA_ACTIONS].some(({ control }) => !controls[control]?.available);

  const runAction = async (key, fn) => {
    setWorking(key);
    try {
      await fn();
    } catch {
      // Keep UI minimal; errors are intentionally silent in-panel.
    } finally {
      setWorking('');
    }
  };

  const renderAction = ({ control, action, label, busyLabel, tone }, size) => (
    <button
      key={control}
      type="button"
      disabled={!usable(control) || Boolean(working)}
      onClick={() => runAction(control, actions[action])}
      className={`rounded-md border font-semibold transition disabled:opacity-50 ${size} ${tone}`}
    >
      {working === control ? busyLabel : label}
    </button>
  );

  const headerStatus = !configured ? 'Not configured' : !connected ? 'Offline' : 'Online';
  const headerTone = !configured ? 'warn' : !connected ? 'danger' : 'good';

  const batteryTone =
    battery == null ? 'muted' : battery >= 60 ? 'good' : battery >= 25 ? 'warn' : 'danger';

  return (
    <CardFrame
      title="Neato Controls"
      className="w-full"
      bodyClassName="text-sm text-slate-200"
      actions={
        <span className={`inline-flex w-auto rounded-sm px-1 py-0.25 text-xs font-semibold ${statusToneClass(headerTone)}`}>
          {headerStatus}
        </span>
      }
    >
      <div className="grid gap-0.5">
        <div className="text-center">
          <p className="text-xs text-slate-400">Control the autonomous Neato robovac. Be nice to him.</p>
        </div>

        {/* Neato's control and status groups depend on card width, not on whether
            the overall desktop viewport happens to cross Tailwind's lg breakpoint. */}
        <div className="grid grid-cols-1 gap-0.5 @[28rem]:grid-cols-2">
          <div className="surface-muted grid gap-0.5">
            <p className="text-xs text-slate-300 text-center">Controls</p>
            {MAIN_ACTIONS.map((entry) => renderAction(entry, LARGE_BUTTON))}
            <div className="grid grid-cols-3 gap-0.5">
              {EXTRA_ACTIONS.map((entry) => renderAction(entry, SMALL_BUTTON))}
            </div>
            <div className="surface-muted grid gap-0.5 pt-0.25">
              <label className="grid gap-0.25 text-xs text-slate-300">
                <span className="text-center">Navigation mode</span>
                <select
                  value={navigationModeValue}
                  disabled={!usable('navigationMode') || Boolean(working)}
                  onChange={(event) => runAction(
                    'navigationMode',
                    () => actions.neatoSetNavigationMode(event.target.value),
                  )}
                  className="field-input w-full text-sm disabled:opacity-50"
                >
                  {!navigationModeOptions.includes(navigationModeValue) ? (
                    <option value="">--</option>
                  ) : null}
                  {navigationModeOptions.map((mode) => (
                    <option key={mode} value={mode}>{mode}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="surface-muted grid gap-0.5 pt-0.25">
              <p className="text-xs text-slate-300 text-center">Power status</p>
              <div className="grid grid-cols-2 gap-0.5">
                <StatusTile label="Battery" value={batteryLabel} tone={batteryTone} />
                <StatusTile label="Voltage" value={voltageLabel} tone="muted" />
                <StatusTile
                  label="Docked"
                  value={docked ? 'Docked' : 'Not docked'}
                  tone={docked ? 'good' : 'muted'}
                  hideLabel
                />
                <StatusTile
                  label="Charging"
                  value={charging ? 'charging' : 'not charging'}
                  tone={charging ? 'good' : 'muted'}
                  hideLabel
                />
              </div>
            </div>
          </div>

          <div className="grid gap-0.5">
            <div className="surface-muted grid gap-0.5">
              <p className="text-xs text-slate-300 text-center">Robot Status</p>
              <div className="grid gap-0.5">
                {/* Shown raw on purpose: BrainSlug owns what these values mean, and a partial
                    translation here could contradict what the robot actually reported. */}
                <RawStatus label="Robot alert" value={neato?.telemetry?.robotAlert} />
                <RawStatus label="Robot error" value={neato?.telemetry?.robotError} />
                <RawStatus label="Robot state" value={neato?.telemetry?.robotState} />
                <RawStatus label="UI state" value={neato?.telemetry?.uiState} />
              </div>
            </div>
          </div>
        </div>

        {!configured || !connected || missingControls ? (
          <p className="text-xs text-slate-400 text-center">
            {!configured
              ? 'Set homeAssistant.neato.device in server config to enable Neato controls.'
              : !connected
                ? 'Home Assistant is offline.'
                : 'Waiting for required Neato entities in Home Assistant.'}
          </p>
        ) : null}
      </div>
    </CardFrame>
  );
}
