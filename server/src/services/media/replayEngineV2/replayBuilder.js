// Replay Builder Pipeline
// Purpose: Assembles selected buffered segments into final replay output video with optional sidebar.
// Scope: Runs the steps in order; clips.js cuts the sources and composition.js lays them out.
const path = require('path');
const { resolveRuntimePath } = require('../../../helpers/dataPaths');
const logger = require('../../../globals/logger').child('replayBuilder');
const replayArchive = require('../replayArchiveService');
const { getReplayDurationMs } = require('./constants');
const { createClipBuilder } = require('./clips');
const { ARCHIVE_LIMIT, planGrid, buildCompositionArgs } = require('./composition');
const { getReplayDrivers, getReplayChat } = require('./sidebarData');

const MAX_SOURCE_LAG_MS = 3000;

function createReplayBuilder({ execFileAsync, fsp, renderSidebarVideo, getVideoEntriesForSource, getAudioEntriesForSource, getRoomAudioEntries, overlapping }) {
  const { runFfmpeg, buildVideoClip, buildAudioClip, buildRoomAudioClip } = createClipBuilder({ execFileAsync, fsp });

  /*
    The window ends when the replay was requested, so it matches the preview the
    user was looking at. A camera running slightly behind pulls the end back so
    no tile freezes early, but one that stopped recording must not drag the
    whole replay into the past.
  */
  function resolveReplayWindow({ sources, requestedAt, durationMs }) {
    const sourceEnds = sources
      .map((source) => Math.max(...getVideoEntriesForSource(source).map((entry) => entry.endMs)))
      .filter((endMs) => endMs > requestedAt - MAX_SOURCE_LAG_MS);
    const tEnd = Math.min(requestedAt, ...sourceEnds);
    return { tEnd, tStart: tEnd - durationMs };
  }

  async function probeMaxFrameSize(paths) {
    let maxWidth = 0, maxHeight = 0;
    for (const filePath of paths) {
      try {
        const { stdout } = await execFileAsync('ffprobe', ['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',filePath]);
        const [wRaw, hRaw] = stdout.trim().split(',');
        const w = Number(wRaw), h = Number(hRaw);
        if (Number.isFinite(w) && Number.isFinite(h)) { maxWidth = Math.max(maxWidth, w); maxHeight = Math.max(maxHeight, h); }
      } catch {}
    }
    return { maxWidth, maxHeight };
  }

  async function collectClips({ sources, tmpDir, window }) {
    const inWindow = (entries) => overlapping(entries, window.tStart, window.tEnd);
    const videos = [];
    const audioPaths = [];
    const missingSources = [];

    for (const [i, source] of sources.entries()) {
      const video = await buildVideoClip({
        entries: inWindow(getVideoEntriesForSource({ type: String(source.type), id: String(source.id) })),
        tmpDir, name: `video-${i}`, window,
      });
      if (!video) {
        missingSources.push({ ...source, reason: 'no video coverage in replay window' });
        continue;
      }

      /*
        Audio workers are separate from selected video sources, even for PTZ
        where the live camera path carries inline Opus. Trim the matching
        source-owned audio window here and let the final graph mix every
        selected source's audio together.
      */
      const audio = await buildAudioClip({
        entries: inWindow(getAudioEntriesForSource(source)), tmpDir, name: `audio-${i}`, window,
      });
      videos.push({ path: video.path, source, video, audio });
      if (audio) audioPaths.push(audio.path);
    }
    if (!videos.length) throw new Error('No replay segments available for selected sources');

    const roomAudioPath = await buildRoomAudioClip({ entries: inWindow(getRoomAudioEntries()), tmpDir, window });
    if (roomAudioPath) audioPaths.push(roomAudioPath);
    return { videos, audioPaths, roomAudioPath, missingSources };
  }

  async function renderSidebar(options) {
    try {
      return await renderSidebarVideo(options);
    } catch (err) {
      // The sidebar is decoration. A browser problem must not cost anyone their replay.
      logger.warn('Replay sidebar failed; continuing without it', { error: err.message });
      return null;
    }
  }

  async function buildReplayVideo(job) {
    const { sources = [], title, includeSidebar = true } = job;
    if (!sources.length) throw new Error('No replay sources selected');
    const durationMs = getReplayDurationMs();
    const window = resolveReplayWindow({ sources, requestedAt: job.createdAt, durationMs });
    const drivers = getReplayDrivers(sources);
    const chat = getReplayChat(window.tStart, window.tEnd);
    /*
      A replay build is disposable, but every intermediate concat list, pinned
      segment, and ffmpeg output is created on the server's behalf. Create a
      unique workspace below SERVER_DATA_DIR so the application never spills
      those writes into the host-wide temporary directory.
    */
    const buildRoot = resolveRuntimePath('replay-builds');
    await fsp.mkdir(buildRoot, { recursive: true });
    const tmpDir = await fsp.mkdtemp(path.join(buildRoot, 'build-'));
    const removeWorkspace = () => fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});

    try {
      const { videos, audioPaths, roomAudioPath, missingSources } = await collectClips({ sources, tmpDir, window });
      const usedSources = videos.map((video) => video.source);
      const frameSize = await probeMaxFrameSize(videos.map((video) => video.path));
      const grid = planGrid({ count: videos.length, ...frameSize });
      const archiveGrid = replayArchive.isMounted()
        ? planGrid({ count: videos.length, ...frameSize, limit: ARCHIVE_LIMIT })
        : null;

      const sidebarPath = includeSidebar
        ? await renderSidebar({ tmpDir, title, durationMs, height: grid.height, pixelRatio: archiveGrid ? archiveGrid.height / grid.height : 1, windowStartMs: window.tStart, drivers, chat })
        : null;

      const composition = { videos, audioPaths, sidebarPath, durationMs };
      const outPath = path.join(tmpDir, 'replay.mp4');
      await runFfmpeg(buildCompositionArgs({ ...composition, grid, outPath }));
      const buffer = await fsp.readFile(outPath);

      if (archiveGrid) {
        // Archiving continues after delivery and needs these clips, so it
        // removes the workspace itself once it is finished.
        replayArchive.archiveReplay({
          job,
          window,
          drivers,
          chat,
          missingSources,
          videos,
          roomAudioPath,
          getReplayArgs: (archivePath) => buildCompositionArgs({ ...composition, grid: archiveGrid, fullQuality: true, outPath: archivePath }),
        }).finally(removeWorkspace);
      } else {
        await removeWorkspace();
      }
      return { buffer, usedSources, missingSources };
    } catch (err) {
      await removeWorkspace();
      throw err;
    }
  }

  return { buildReplayVideo };
}

module.exports = { createReplayBuilder };
