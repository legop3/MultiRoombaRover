// Cuts the buffered segments of each source down to the replay window.
const path = require('path');
const { FFMPEG_BIN, TARGET_FPS } = require('./constants');

const AUDIO_OUTPUT_ARGS = ['-vn', '-ac', '1', '-ar', '48000', '-c:a', 'aac', '-b:a', '96k'];

function createClipBuilder({ execFileAsync, fsp }) {
  const runFfmpeg = (args) => execFileAsync(FFMPEG_BIN, ['-y', '-hide_banner', '-loglevel', 'error', ...args]);

  async function concatFiles(inputPaths, outPath) {
    const listPath = `${outPath}.concat.txt`;
    const body = inputPaths.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join('\n');
    await fsp.writeFile(listPath, `${body}\n`, 'utf8');
    await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outPath]);
  }

  async function pinSegmentFiles(entries, tmpDir, prefix) {
    /*
      Replay segment files live in a rolling buffer, so cleanup can unlink one
      while a slower replay build is still working. Pinning selected files into
      the per-build temp directory gives ffmpeg stable paths for the whole build.
      A hard link is preferred because it is cheap and keeps the inode alive even
      when cleanup removes the original directory entry; copyFile is the fallback
      for filesystems that do not support linking across the involved paths.
    */
    const pinned = [];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const pinnedPath = path.join(tmpDir, `${prefix}-${String(i).padStart(4, '0')}.mp4`);
      try {
        await fsp.link(entry.filePath, pinnedPath);
      } catch (linkErr) {
        try {
          await fsp.copyFile(entry.filePath, pinnedPath);
        } catch (copyErr) {
          continue;
        }
      }
      pinned.push({ ...entry, filePath: pinnedPath });
    }
    return pinned;
  }

  // Joins one source's segments and trims them to the window. Returns null when nothing was recorded.
  // The untrimmed join is returned too because the archive keeps the recording as captured.
  async function buildTrimmedClip({ entries, tmpDir, name, extension, outputArgs, window }) {
    const pinned = await pinSegmentFiles(entries, tmpDir, `${name}-seg`);
    if (!pinned.length) return null;
    const joinedPath = path.join(tmpDir, `${name}.${extension}`);
    await concatFiles(pinned.map((entry) => entry.filePath), joinedPath);
    const firstStartMs = pinned[0].startMs;
    const from = Math.max(0, (window.tStart - firstStartMs) / 1000);
    const to = Math.max(from + 0.1, (window.tEnd - firstStartMs) / 1000);
    const trimmedPath = path.join(tmpDir, `${name}.trim.${extension}`);
    await runFfmpeg(['-ss', from.toFixed(3), '-to', to.toFixed(3), '-i', joinedPath, ...outputArgs, trimmedPath]);
    return { path: trimmedPath, joinedPath, startMs: firstStartMs };
  }

  const buildVideoClip = (options) => buildTrimmedClip({
    ...options,
    extension: 'mp4',
    outputArgs: ['-an', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', String(TARGET_FPS)],
  });
  const buildAudioClip = (options) => buildTrimmedClip({ ...options, extension: 'm4a', outputArgs: AUDIO_OUTPUT_ARGS });

  async function buildRoomAudioClip({ entries, tmpDir, window: { tStart, tEnd } }) {
    const pinned = await pinSegmentFiles(entries, tmpDir, 'room-audio-seg');
    if (!pinned.length) return null;
    // Place each segment at its recorded time. A mic joining late or
    // reconnecting must leave silence in the gap, not shift its speech earlier.
    const inputs = pinned.flatMap((entry) => ['-i', entry.filePath]);
    const filters = pinned.map((entry, index) => {
      const start = Math.max(0, (tStart - entry.startMs) / 1000);
      const duration = (Math.min(tEnd, entry.endMs) - Math.max(tStart, entry.startMs)) / 1000;
      const delay = Math.max(0, Math.round(entry.startMs - tStart));
      return `[${index}:a]atrim=start=${start.toFixed(3)}:duration=${duration.toFixed(3)},asetpts=PTS-STARTPTS,adelay=${delay}:all=1[room${index}]`;
    });
    const refs = pinned.map((_, index) => `[room${index}]`).join('');
    filters.push(`${refs}amix=inputs=${pinned.length}:normalize=0[roomout]`);
    const outPath = path.join(tmpDir, 'room-audio.m4a');
    await runFfmpeg([...inputs, '-filter_complex', filters.join(';'), '-map', '[roomout]', ...AUDIO_OUTPUT_ARGS, outPath]);
    return outPath;
  }

  return { runFfmpeg, buildVideoClip, buildAudioClip, buildRoomAudioClip };
}

module.exports = { createClipBuilder };
