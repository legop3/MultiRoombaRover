// A replay job: what was requested, what it is called, and how its progress is worded.
// Shared by Discord commands and web requests so both describe a replay the same way.
const { normalizeText, compactJoin } = require('../../../helpers/text');

function buildReplayJobId(prefix = 'replay') {
  // Replay rendering continues after the initial command/socket acknowledgement.
  // The id is deliberately short but unique enough for correlating UI status, Discord messages, and logs.
  const safePrefix = normalizeText(prefix).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'replay';
  return `${safePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function sourceKey(source) {
  return `${source?.type}:${source?.id}`;
}

function sourceName(source) {
  return normalizeText(source?.label) || normalizeText(source?.id) || 'unknown source';
}

function describeSource(source) {
  const label = sourceName(source);
  if (source?.type === 'room') return `${label} room camera`;
  return label;
}

function sanitizeReplayTitleForFilename(title) {
  // Replay filenames are exposed by both Discord and the server-hosted fallback.
  // The title may originate from chat/web input, so strip separators and cap its
  // length before it is used in an attachment name, URL, or local filesystem path.
  const cleaned = String(title || '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
  return cleaned || 'replay';
}

function buildReplayFilename(job = {}) {
  const title = sanitizeReplayTitleForFilename(job.title);
  const createdAt = Number(job.createdAt);

  // The job creation time is shared by every delivery path. Using it instead
  // of the later upload/hosting time guarantees that a Discord upload and its
  // local fallback describe the same replay with the same readable filename.
  // Date.now() is retained only as a defensive fallback for older callers that
  // construct a minimal job object without going through createReplayJob().
  const timestamp = Number.isFinite(createdAt) && createdAt > 0
    ? Math.trunc(createdAt)
    : Date.now();
  return `${title} ${timestamp}.mp4`;
}

function buildReplayTitle({ explicitTitle = '', sources = [] } = {}) {
  const trimmed = normalizeText(explicitTitle).slice(0, 120);
  if (trimmed) return trimmed;

  const list = Array.isArray(sources) ? sources : [];
  if (!list.length) return 'Replay';

  const roomCount = list.filter((entry) => entry?.type === 'room').length;
  const roverCount = list.filter((entry) => entry?.type === 'rover').length;
  if (roomCount && !roverCount) return roomCount === 1 ? `Replay: ${sourceName(list[0])}` : 'Replay: Room Cameras';
  if (roverCount && !roomCount && list.length === 1) return `Replay: ${sourceName(list[0])}`;

  // Multi-source titles identify the replay target without claiming the requester was driving.
  // Actual driver context is put in the caption where it can be based on live server state.
  const shown = list.slice(0, 2).map(sourceName);
  const remaining = list.length - shown.length;
  return `Replay: ${compactJoin(shown)}${remaining > 0 ? ` + ${remaining} more` : ''}`;
}

function buildSourceSummary(sources = []) {
  const list = Array.isArray(sources) ? sources : [];
  if (!list.length) return 'no sources';
  return compactJoin(list.map(describeSource));
}

function normalizeReplaySources(sources = []) {
  return (Array.isArray(sources) ? sources : [])
    .filter((source) => source?.type && source?.id != null)
    .map((source) => ({
      type: source.type,
      id: String(source.id),
      label: source.label || String(source.id),
    }));
}

function normalizeUserError(err) {
  const message = normalizeText(err?.message || err);
  if (!message) return 'Replay failed.';
  if (/No replay segments available/i.test(message)) return 'Replay failed: no recent video coverage was available for the selected source.';
  if (/No replay sources selected/i.test(message)) return 'Replay failed: no replay sources were selected.';
  if (/upload did not return/i.test(message)) return 'Replay failed: Discord did not confirm the video upload.';
  if (/attachment URL/i.test(message)) return 'Replay failed: Discord uploaded the message without a playable video URL.';
  if (/Replay channel not configured/i.test(message)) return 'Replay failed: the Discord replay channel is not configured.';
  return `Replay failed: ${message}`;
}

function createReplayJob({ id = null, requester = 'Discord', source = 'discord', title = '', sources = [], includeSidebar = true, requestedBy = null } = {}) {
  const normalizedSources = normalizeReplaySources(sources);
  const resolvedTitle = buildReplayTitle({ explicitTitle: title, sources: normalizedSources });
  return {
    id: id || buildReplayJobId(source),
    source,
    requester: normalizeText(requester) || 'Discord',
    title: resolvedTitle,
    sources: normalizedSources,
    includeSidebar: includeSidebar !== false,
    requestedBy: requestedBy && typeof requestedBy === 'object' ? { ...requestedBy } : null,
    createdAt: Date.now(),
  };
}

function buildAcceptedMessage(job) {
  return `Replay accepted. Building **${job.title}** from ${buildSourceSummary(job.sources)}.`;
}

function buildStatusMessage(job, status) {
  if (status === 'building') return `Replay building: **${job.title}**`;
  if (status === 'uploading') return `Replay uploading to Discord: **${job.title}**`;
  if (status === 'ready') return `Replay ready: **${job.title}**`;
  return `Replay ${status}: **${job.title}**`;
}

module.exports = {
  buildReplayJobId,
  buildReplayTitle,
  buildReplayFilename,
  createReplayJob,
  normalizeReplaySources,
  sourceKey,
  describeSource,
  buildAcceptedMessage,
  buildStatusMessage,
  normalizeUserError,
};
