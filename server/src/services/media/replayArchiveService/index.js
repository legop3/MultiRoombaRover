// Replay Archive Service
// Purpose: Saves every replay at full size, with its source clips, when an operator mounts a folder at /replays.
// Scope: Only ever adds files. It never deletes anything and never stops trying, even when the drive is full.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const logger = require('../../../globals/logger').child('replayArchive');
const { loadConfig } = require('../../../configuration');
const { FFMPEG_BIN } = require('../replayEngineV2/constants');

const execFileAsync = promisify(execFile);
// The image does not contain this folder, so it existing means the operator mounted one.
const ARCHIVE_DIR = process.env.REPLAY_ARCHIVE_DIR || '/replays';
const SPACE_CHECK_MS = 60 * 1000;
const LOW_SPACE_PERCENT = 10;
// Recovering needs a little more room so hovering around the limit cannot repeat the warning.
const SPACE_RECOVERED_PERCENT = 12;

let queue = Promise.resolve();
let space = null;
let lastError = null;
// Active problems by kind. Discord delivery records which administrators it has
// tried in `attempted`, so a problem found before the bot connects still gets sent.
const problems = new Map();

function isMounted() {
  return fs.existsSync(ARCHIVE_DIR);
}

function raiseProblem(kind, title, description) {
  if (!problems.has(kind)) problems.set(kind, { title, description, attempted: new Set() });
}

function formatGigabytes(bytes) {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

async function checkSpace() {
  if (!isMounted()) {
    space = null;
    problems.delete('space');
    return;
  }
  try {
    const stat = await fsp.statfs(ARCHIVE_DIR);
    const freeBytes = stat.bavail * stat.bsize;
    const totalBytes = stat.blocks * stat.bsize;
    const freePercent = totalBytes ? (freeBytes / totalBytes) * 100 : 0;
    space = { freeBytes, totalBytes, low: freePercent < LOW_SPACE_PERCENT };
    if (space.low) {
      raiseProblem('space', 'Replay drive is almost full',
        `${formatGigabytes(freeBytes)} of ${formatGigabytes(totalBytes)} is free. Replays are still being saved and nothing will be deleted, so please make room or use a bigger drive.`);
    } else if (freePercent >= SPACE_RECOVERED_PERCENT) {
      problems.delete('space');
    }
  } catch (err) {
    logger.warn('Unable to check replay drive space', { error: err.message });
  }
}

// Limits by bytes because filesystems do, and drops characters Windows-formatted drives reject.
function safeName(value, fallback) {
  const cleaned = String(value || '').replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const shortened = Buffer.from(cleaned).subarray(0, 150).toString().replace(/\uFFFD+$/u, '');
  return shortened.replace(/^\.+|[. ]+$/g, '') || fallback;
}

function formatFolderTime(ts) {
  const options = {
    timeZone: loadConfig().timezone || undefined, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  };
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', options).formatToParts(ts).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}-${parts.minute}-${parts.second}`;
}

async function createReplayFolder(job) {
  const folder = path.join(ARCHIVE_DIR, `${formatFolderTime(job.createdAt)} ${safeName(job.title, 'Replay')}`);
  try {
    await fsp.mkdir(folder);
    return folder;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    // Clocks going back can repeat a time. Never reuse another replay's folder.
    const unique = `${folder} ${job.id}`;
    await fsp.mkdir(unique);
    return unique;
  }
}

async function runFfmpeg(args) {
  try {
    // Low priority keeps this second encode from competing with live video.
    await execFileAsync('nice', ['-n', '15', FFMPEG_BIN, '-n', '-hide_banner', '-loglevel', 'error', ...args]);
  } catch (err) {
    throw new Error(String(err.stderr || '').trim().split('\n').at(-1) || err.message);
  }
}

// Copies the recorded streams without re-encoding, keeping audio in step with the picture.
function sourceClipArgs({ video, audio }, outPath) {
  if (!audio) return ['-i', video.joinedPath, '-c', 'copy', outPath];
  const audioOffset = ((audio.startMs - video.startMs) / 1000).toFixed(3);
  return ['-i', video.joinedPath, '-itsoffset', audioOffset, '-i', audio.joinedPath, '-map', '0:v', '-map', '1:a', '-c', 'copy', outPath];
}

function buildReplayInfo({ job, window, drivers, chat, missingSources, sourceFiles }) {
  return {
    id: job.id,
    title: job.title,
    requestedBy: job.requester,
    requestedFrom: job.source,
    requestedAt: new Date(job.createdAt).toISOString(),
    startsAt: new Date(window.tStart).toISOString(),
    endsAt: new Date(window.tEnd).toISOString(),
    durationSeconds: (window.tEnd - window.tStart) / 1000,
    sources: sourceFiles.map(({ source, file, clip }) => ({
      type: source.type, id: source.id, name: source.label, file, fileStartsAt: new Date(clip.video.startMs).toISOString(),
    })),
    missingSources,
    drivers: drivers.map(({ nickname, roverId, roverName, batteryState }) => ({
      nickname, roverId, roverName, batteryPercent: batteryState?.percentDisplay ?? null,
    })),
    chat: chat.map((message) => ({
      at: new Date(message.ts).toISOString(), nickname: message.nickname, text: message.text,
      roverName: message.roverName || null, fromDiscord: Boolean(message.fromDiscord),
    })),
  };
}

async function saveReplay(replay) {
  const folder = await createReplayFolder(replay.job);
  const sourcesDir = path.join(folder, 'sources');
  await fsp.mkdir(sourcesDir);

  const usedNames = new Set(['room-audio']);
  const sourceFiles = replay.videos.map((clip) => {
    let name = safeName(clip.source.label, 'Camera');
    // Compare without case because some drives treat "Cam" and "cam" as one file.
    if (usedNames.has(name.toLowerCase())) name = `${name} ${safeName(`${clip.source.type} ${clip.source.id}`, 'Camera')}`;
    usedNames.add(name.toLowerCase());
    return { clip, source: clip.source, file: `sources/${name}.mp4` };
  });

  const steps = [
    () => fsp.writeFile(path.join(folder, 'replay.json'), `${JSON.stringify(buildReplayInfo({ ...replay, sourceFiles }), null, 2)}\n`, { flag: 'wx' }),
    ...sourceFiles.map(({ clip, file }) => () => runFfmpeg(sourceClipArgs(clip, path.join(folder, file)))),
    ...(replay.roomAudioPath ? [() => fsp.copyFile(replay.roomAudioPath, path.join(sourcesDir, 'room-audio.m4a'))] : []),
    () => runFfmpeg(replay.getReplayArgs(path.join(folder, 'replay.mp4'))),
  ];
  // One failed file must not stop the others from being saved.
  let firstError = null;
  for (const step of steps) {
    try {
      await step();
    } catch (err) {
      firstError ||= err;
    }
  }
  if (firstError) throw firstError;
  logger.info('Replay archived', { folder });
}

function describeFailure(err) {
  if (err.code === 'EACCES' || err.code === 'EPERM') {
    const uid = process.getuid();
    return `The server is not allowed to write to the mounted replay folder. On the server computer, run \`sudo chown ${uid}:${uid} <folder>\` with the folder mounted at ${ARCHIVE_DIR}.`;
  }
  return `Reason: ${err.message.slice(0, 500)}`;
}

// Resolves when the replay is saved or has failed; it never rejects. Saves run
// one at a time so several replays cannot start several full-size encodes.
function archiveReplay(replay) {
  queue = queue.then(async () => {
    try {
      await saveReplay(replay);
      lastError = null;
      problems.delete('save');
    } catch (err) {
      const reason = describeFailure(err);
      lastError = reason;
      logger.warn('Replay archive failed', { jobId: replay.job.id, error: err.message });
      raiseProblem('save', 'A replay could not be fully archived',
        `${reason}\n\nNormal replays still work, and the server will keep trying to archive every new one.`);
    }
    await checkSpace();
  });
  return queue;
}

function getArchiveStatus() {
  return { mounted: isMounted(), space, error: lastError };
}

function getProblems() {
  return [...problems.values()];
}

checkSpace();
setInterval(checkSpace, SPACE_CHECK_MS).unref();

module.exports = { isMounted, archiveReplay, getArchiveStatus, getProblems };
