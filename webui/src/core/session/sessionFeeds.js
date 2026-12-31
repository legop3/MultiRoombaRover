// Session Feeds
// Purpose: Stores the one-off server events that arrive alongside the session tree (logs, alerts, replays, notices).
import { listen } from '../socket/listen.js';

const LOG_LIMIT = 200;
const ALERT_LIMIT = 50;

function appendLimited(list, entry, limit) {
  return [...list.slice(-(limit - 1)), entry];
}

function textOr(value, fallback) {
  return (typeof value === 'string' && value.trim()) || fallback;
}

function objectOrNull(value) {
  return value && typeof value === 'object' ? value : null;
}

export function addAlert(store, alert) {
  store.setState((prev) => ({
    ...prev,
    alerts: appendLimited(prev.alerts, { ...alert, receivedAt: Date.now() }, ALERT_LIMIT),
  }));
}

export function attachSessionFeeds(socket, store) {
  return listen(socket, {
    'log:init': (entries = []) => store.setState({ logs: entries }),
    'log:entry': (entry) =>
      store.setState((prev) => ({ ...prev, logs: appendLimited(prev.logs, entry, LOG_LIMIT) })),
    'adminlog:init': (entries = []) => store.setState({ adminLogs: entries }),
    'adminlog:entry': (entry) =>
      store.setState((prev) => ({ ...prev, adminLogs: appendLimited(prev.adminLogs, entry, LOG_LIMIT) })),
    'overseer:state': (payload) => store.setState({ overseerControlState: objectOrNull(payload) }),
    // Overseer memory is intentionally stored separately from session sync so
    // the vote panel can refresh as soon as the overseer writes memory.
    'overseer:memory': (payload) => store.setState({ overseerMemory: objectOrNull(payload) }),
    'alert:new': (payload = {}) => addAlert(store, payload),
    'replay:ready': (payload = {}) => {
      if (!payload?.jobId || !payload?.url) return;
      /*
        The client needs only the newest completed replay for immediate
        presentation on spectator and server-display routes. Replay request
        panels listen to the live socket event instead, because retaining media
        for those panels would make an old popup return after a tab remount.
        Keeping one media slot here also avoids turning replays into a library.
      */
      store.setState({ latestReplay: { ...payload, receivedAt: Date.now() } });
    },
    'replay:failed': (payload = {}) =>
      addAlert(store, {
        id: `replay-failed-${payload?.jobId || Date.now()}`,
        title: 'Replay failed',
        message: textOr(payload?.message, 'Replay failed after being accepted.'),
        color: '#f59e0b',
        lifetimeMs: 6000,
      }),
    /*
      The server sends this event immediately before closing an older duplicate
      tab. Persisting the reason in app state lets the UI replace the whole
      page with a clear blocking screen instead of leaving users on a normal
      disconnected interface that looks recoverable.
    */
    'session:duplicateIdentity': (payload = {}) =>
      store.setState({
        duplicateIdentityBlock: {
          ...payload,
          message: textOr(payload?.message, 'This driver session is already active in another tab.'),
          receivedAt: Date.now(),
        },
      }),
    /*
      Removal reasons arrive as socket events because the next normal session
      sync only says "not assigned". Keeping the explanation outside the
      session tree lets the no-rover video panel tell the user why control was
      removed after admin, safety, or idle-removal actions.
    */
    'session:roverRemovalNotice': (payload = {}) =>
      store.setState({
        roverRemovalNotice: {
          ...payload,
          title: textOr(payload?.title, 'Removed from rover'),
          message: textOr(payload?.message, 'You were removed from the rover.'),
          receivedAt: Date.now(),
        },
      }),
  });
}
