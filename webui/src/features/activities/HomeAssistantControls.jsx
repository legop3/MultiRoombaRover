// Home Assistant Controls
// Purpose: Defines the Home Assistant Controls module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useMemo } from 'react';
import { useSessionActions, useSessionSelector } from '../../core/session/SessionContext.jsx';
import ControlHint from '../../ui/ControlHint/index.jsx';
import CardFrame from '../../ui/CardFrame.jsx';
import { isFeatureEnabled } from '../../lib/features.js';
import LampTile from './LampTile.jsx';
import StatusBadge from './StatusBadge.jsx';

export default function HomeAssistantControls() {
  const enabled = useSessionSelector((state) => isFeatureEnabled(state, 'homeAssistant'));

  /*
    Feature existence is owned here, not by each layout that happens to mount
    room lights. Disabled integrations render nothing; enabled integrations
    can still show offline/configuration states inside the panel.
  */
  if (!enabled) return null;

  return <HomeAssistantControlsContent />;
}

function HomeAssistantControlsContent() {
  const ha = useSessionSelector((state) => state.session?.homeAssistant || null);
  const { homeAssistantToggle, homeAssistantSetLightColor, homeAssistantSetLightWhite } =
    useSessionActions();
  const role = useSessionSelector((state) => state.session?.role || null);
  const mode = useSessionSelector((state) => state.session?.mode || null);
  const entities = useMemo(() => ha?.entities || [], [ha?.entities]);
  const lightPolicy = ha?.lightPolicy || null;
  const adminCanControlLockedLights = role === 'lockdown' || (role === 'admin' && mode !== 'lockdown');
  const lightPolicyLocked = Boolean(lightPolicy?.locked || lightPolicy?.lockedOn);
  const controlsLocked = lightPolicyLocked && !adminCanControlLockedLights;
  const lockState = lightPolicy?.lockState || (lightPolicy?.lockedOn ? 'on' : null);
  const onKeyLabel = <ControlHint actionId="homeAssistantOn" />;
  const offKeyLabel = <ControlHint actionId="homeAssistantOff" />;

  if (!ha?.enabled) {
    return (
      <CardFrame title="Room Lights" bodyClassName="space-y-0.5 text-sm text-slate-400">
        <p className="text-slate-500">Not configured on the server.</p>
      </CardFrame>
    );
  }

  if (entities.length === 0) {
    return (
      <CardFrame title="Room Lights" bodyClassName="space-y-0.5 text-sm text-slate-400">
        <p className="text-slate-500">No lights or switches configured.</p>
      </CardFrame>
    );
  }

  const connected = Boolean(ha?.connected);

  const actions = (
    <>
      <div className="flex items-center gap-0.5 text-[0.68rem] text-slate-400">
        <span className="flex items-center gap-0.5">
          <span>On</span>
          {onKeyLabel ? <KeyPill label={onKeyLabel} /> : null}
        </span>
        <span className="flex items-center gap-0.5">
          <span>Off</span>
          {offKeyLabel ? <KeyPill label={offKeyLabel} /> : null}
        </span>
      </div>
      {lightPolicyLocked ? <StatusBadge label={lockState === 'off' ? 'Locked Off' : 'Locked On'} tone="warn" /> : null}
      <StatusBadge label={connected ? 'Connected' : 'Offline'} tone={connected ? 'success' : 'warn'} />
    </>
  );

  return (
    <CardFrame title="Room Lights" actions={actions} bodyClassName="space-y-0.5 text-base">
      {lightPolicyLocked ? (
        <p className="rounded-sm border border-amber-600/60 bg-amber-900/40 px-1 py-0.5 text-xs text-amber-100">
          {adminCanControlLockedLights
            ? lockState === 'off'
              ? 'Lights are locked off. Admin room lights remain available.'
              : 'Lights are locked on. Admin room lights remain available.'
            : lockState === 'off'
              ? 'Lights are locked off. Room lights are disabled.'
              : 'Lights are locked on. Room lights are disabled.'}
        </p>
      ) : null}
      {/* Each lamp declares only the smallest width at which its title, status,
          and swatches remain useful. Auto-fit then derives the column and row
          count directly from the card width without layout-specific breakpoints. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-0.5">
        {entities.map((entity) => (
          <LampTile
            key={entity.id}
            entity={entity}
            connected={connected}
            controlsLocked={controlsLocked}
            onToggle={homeAssistantToggle}
            onSetColor={homeAssistantSetLightColor}
            onSetWhite={homeAssistantSetLightWhite}
          />
        ))}
      </div>
    </CardFrame>
  );
}

function KeyPill({ label }) {
  if (!label) return null;
  return <span className="rounded-sm border border-slate-600 px-1 text-[0.65rem] text-slate-300">{label}</span>;
}
