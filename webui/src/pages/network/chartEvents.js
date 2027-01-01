// Chart Events
// Purpose: Decides which row, label and colour each recorded connection event gets.

export const PURPLE = '#b78aff';
export const GREEN = '#54d3a0';

export const eventStyles = {
  switch: { label: 'Switch', color: '#ff9d32' },
  startFailed: { label: 'Start failed', color: '#ff6950' },
  timeout: { label: 'Timeout', color: '#ff6040' },
  join: { label: 'Join', color: '#aaff00' },
  leave: { label: 'Leave', color: '#ffffff' },
  unknown: { label: 'End?', color: '#9aa1ad' },
  drop: { label: 'Drop', color: '#ff3838' },
  stall: { label: 'Stall', color: '#ffbb00' },
  back: { label: 'Back', color: '#00dfff' },
};

// All rows share a timestamp axis; PTZ readers are separate from other WebRTC readers.
export const lanes = [
  { label: 'Socket.IO', color: PURPLE },
  { label: 'WebRTC', color: '#58d5ee' },
  { label: 'PTZ', color: GREEN },
];

// Online-users timeline rendered as a same-styled row first; its content is drawn separately.
export const usersLane = { label: 'WAN tabs', color: PURPLE, users: true };

export const orderedLanes = [usersLane, ...lanes];

export function chartEvent(e) {
  if (e.kind.includes(':')) {
    const [media, kind] = e.kind.split(':');
    if (['webrtc', 'ptz', 'audio', 'video'].includes(media) && eventStyles[kind]) return { ...e, lane: media === 'ptz' ? 2 : 1, kind };
    return null;
  }
  if (e.kind === 'startFailed') return { ...e, lane: e.source === 'ptz-camera' ? 2 : 1 };
  if (e.kind === 'switch') return { ...e, lane: 1 };
  if (e.kind === 'stall' || e.kind === 'resume') return { ...e, lane: e.source === 'ptz-camera' ? 2 : 1, kind: e.kind === 'resume' ? 'back' : 'stall' };
  let kind = { connect: 'join', reconnect: 'back', drop: 'drop' }[e.kind];
  if (e.kind === 'drop' && e.reason === 'ping timeout') kind = 'timeout';
  if (e.kind === 'close') kind = ['Page exited', 'Planned closure', 'client namespace disconnect', 'server namespace disconnect', 'server shutting down'].includes(e.reason) ? 'leave' : 'unknown';
  return kind ? { ...e, lane: 0, kind } : null;
}
