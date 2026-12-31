// Replay Builder Pipeline
// Purpose: Assembles selected buffered segments into final replay output video with optional sidebar.
// Scope: Runs the steps in order; clips.js cuts the sources and composition.js lays them out.
const path = require('path');
const { resolveRuntimePath } = require('../../../helpers/dataPaths');
const { BUILD_DURATION_MS, BUILD_GUARD_MS } = require('./constants');
const { createClipBuilder } = require('./clips');
const { planGrid, buildCompositionArgs } = require('./composition');
const { buildDriverBatterySnapshot, buildChatEventsForWindow } = require('./sidebarData');

function createReplayBuilder({ execFileAsync, fsp, renderSidebarVideo, getVideoEntriesForSource, getAudioEntriesForSource, getRoomAudioEntries, overlapping }) {
  const { runFfmpeg, buildVideoClip, buildAudioClip, buildRoomAudioClip } = createClipBuilder({ execFileAsync, fsp });

  function resolveReplayWindow({ sources = [], nowMs, guardMs, durationMs }) {
    const tentativeEnd = nowMs - guardMs;
    const sourceEnds = [];
    for (const source of sources) {
      const sourceId = String(source.id);
      const allEntries = getVideoEntriesForSource({ type: String(source.type), id: sourceId });
      if (!Array.isArray(allEntries) || !allEntries.length) continue;
      const bounded = allEntries.filter((entry) => Number.isFinite(entry?.endMs) && entry.endMs <= tentativeEnd);
      if (!bounded.length) continue;
      const latest = bounded.reduce((best, entry) => (entry.endMs > best.endMs ? entry : best), bounded[0]);
      sourceEnds.push(latest.endMs);
    }
    const alignedEnd = sourceEnds.length ? Math.min(...sourceEnds) : tentativeEnd;
    return { tEnd: alignedEnd, tStart: alignedEnd - durationMs };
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
      const videoPath = await buildVideoClip({
        entries: inWindow(getVideoEntriesForSource({ type: String(source.type), id: String(source.id) })),
        tmpDir, name: `video-${i}`, window,
      });
      if (!videoPath) {
        missingSources.push({ ...source, reason: 'no video coverage in replay window' });
        continue;
      }
      videos.push({ path: videoPath, source });

      /*
        Audio workers are separate from selected video sources, even for PTZ
        where the live camera path carries inline Opus. Trim the matching
        source-owned audio window here and let the final graph mix every
        selected source's audio together.
      */
      const audioPath = await buildAudioClip({
        entries: inWindow(getAudioEntriesForSource(source)), tmpDir, name: `audio-${i}`, window,
      });
      if (audioPath) audioPaths.push(audioPath);
    }
    if (!videos.length) throw new Error('No replay segments available for selected sources');

    const roomAudioPath = await buildRoomAudioClip({ entries: inWindow(getRoomAudioEntries()), tmpDir, window });
    if (roomAudioPath) audioPaths.push(roomAudioPath);
    return { videos, audioPaths, missingSources };
  }

  async function buildReplayVideo({ sources = [], title = 'Replay', includeSidebar = true } = {}) {
    if (!Array.isArray(sources) || !sources.length) throw new Error('No replay sources selected');
    const window = resolveReplayWindow({
      sources,
      nowMs: Date.now(),
      guardMs: BUILD_GUARD_MS,
      durationMs: BUILD_DURATION_MS,
    });
    /*
      A replay build is disposable, but every intermediate concat list, pinned
      segment, and ffmpeg output is created on the server's behalf. Create a
      unique workspace below SERVER_DATA_DIR so the application never spills
      those writes into the host-wide temporary directory.
    */
    const buildRoot = resolveRuntimePath('replay-builds');
    await fsp.mkdir(buildRoot, { recursive: true });
    const tmpDir = await fsp.mkdtemp(path.join(buildRoot, 'build-'));

    try {
      const { videos, audioPaths, missingSources } = await collectClips({ sources, tmpDir, window });
      const usedSources = videos.map((video) => video.source);
      const frameSize = await probeMaxFrameSize(videos.map((video) => video.path));
      const grid = planGrid({ count: videos.length, ...frameSize });

      let sidebarPath = null;
      if (includeSidebar) {
        const roverIds = usedSources.filter((entry) => entry?.type === 'rover').map((entry) => String(entry.id));
        sidebarPath = await renderSidebarVideo({
          tmpDir,
          title,
          durationSec: BUILD_DURATION_MS / 1000,
          height: grid.height,
          windowStartMs: window.tStart,
          driverBatteryLines: buildDriverBatterySnapshot(roverIds),
          chatEvents: buildChatEventsForWindow(window.tStart, window.tEnd),
        });
      }

      const outPath = path.join(tmpDir, 'replay.mp4');
      await runFfmpeg(buildCompositionArgs({ videos, audioPaths, sidebarPath, grid, outPath }));
      return { buffer: await fsp.readFile(outPath), usedSources, missingSources };
    } finally {
      try { await fsp.rm(tmpDir, { recursive: true, force: true }); } catch {}
    }
  }

  return { buildReplayVideo };
}

module.exports = { createReplayBuilder };
