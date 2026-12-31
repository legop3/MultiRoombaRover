// Shared Input Actions
// Purpose: Implements the one-press actions that keyboard and gamepad bindings both offer.
// Scope: Device managers decide when a binding fires; `latest` is their ref snapshot of current state and callbacks.
import { SONG_DEFAULT_DURATION, SONG_DEFAULT_NOTE, SONG_NOTE_RANGE } from '../constants.js';
import { nextVideoFilter } from '../../../lib/videoFilters.js';

export function toggleDocking(latest) {
  latest.sendCommand(latest.dockTelemetry.cameraLocked ? 'cancelDocking' : 'enterDocking');
}

export function stepSongNote(latest, direction) {
  const [minNote, maxNote] = SONG_NOTE_RANGE;
  const current = typeof latest.songNote === 'number' ? latest.songNote : SONG_DEFAULT_NOTE;
  const candidate = current + direction;
  const wrapped = candidate > maxNote ? minNote : candidate < minNote ? maxNote : candidate;
  const note = latest.setSongNote(wrapped);
  latest.sendSong([{ note, duration: SONG_DEFAULT_DURATION }], { slot: 0 });
}

export function cycleVideoFilter(latest) {
  // Update through the same settings namespace as the Page settings dropdown so the shortcuts
  // and menu never maintain separate copies of the selected filter.
  const nextFilter = nextVideoFilter(latest.videoColorFilter);
  latest.saveVideoSettings((current) => ({ ...(current ?? {}), colorFilter: nextFilter }));
  latest.pushAlert({
    // Reuse one alert lane for filter changes so fast cycling refreshes the indicator instead
    // of covering the interface with a stack of filter toasts.
    id: 'video-filter-active',
    title: 'Video filter',
    // The message intentionally uses the raw filter key; no label mapping is needed because
    // these are the same keys persisted in the setting and cycled by the shortcut.
    message: `Rover video filter: ${nextFilter}`,
    color: '#38bdf8',
    lifetimeMs: 1600,
  });
}

export function cycleRoomLights(latest, targetState) {
  const homeAssistant = latest.homeAssistant;
  if (!homeAssistant?.enabled || !homeAssistant?.connected) return;
  /*
    Room-light lock disables these shortcuts for normal users because they are part of the public
    room-control surface. Admin sessions are allowed through when the current site mode would also
    allow their socket command, so shortcuts match the server-side authorization and the clickable
    Room Lights panel.
  */
  if (
    (homeAssistant.lightPolicy?.locked || homeAssistant.lightPolicy?.lockedOn) &&
    !latest.adminCanControlLockedLights
  ) {
    return;
  }
  const entities = (homeAssistant.entities ?? []).filter(
    (entity) =>
      (entity.type === 'light' || entity.type === 'switch') &&
      entity.available !== false &&
      entity.state !== 'unavailable',
  );
  // Turning off walks the list backwards, undoing the order lights were turned on.
  const ordered = targetState === 'on' ? entities : [...entities].reverse();
  const next = ordered.find((entity) =>
    targetState === 'on' ? entity.state !== 'on' : entity.state === 'on',
  );
  if (next) latest.homeAssistantSetState(next.id, targetState).catch(() => {});
}
