// Lays the clips out as a grid, with the sidebar beside it, as one ffmpeg command.
const { BUILD_DURATION_MS, TARGET_FPS, MAX_WIDTH, MAX_HEIGHT, MAX_BYTES } = require('./constants');

function buildGridLayout(count) {
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  return { cols, rows };
}

// The encoder only accepts even frame sizes.
function clampEven(value) {
  return Math.max(2, Math.floor(value / 2) * 2);
}

function escapeDrawtext(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/,/g, '\\,')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/%/g, '\\%');
}

function scalePadFilter(tileWidth, tileHeight, titleText = '') {
  const safeTitle = escapeDrawtext(titleText);
  return `scale=${tileWidth}:${tileHeight}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${tileWidth}:${tileHeight}:(ow-iw)/2:(oh-ih)/2:color=black,drawtext=text='${safeTitle}':x=(w-text_w)/2:y=7:fontsize=14:fontcolor=white:borderw=1:bordercolor=black@0.7:box=1:boxcolor=black@0.52:boxborderw=4,setsar=1`;
}

// Tiles are as large as the largest source, shrunk only when the whole grid would exceed the output limit.
function planGrid({ count, maxWidth, maxHeight }) {
  const { cols, rows } = buildGridLayout(count);
  const width = maxWidth || 640;
  const height = maxHeight || 360;
  const scale = Math.min(1, MAX_WIDTH / (width * cols), MAX_HEIGHT / (height * rows));
  const tileWidth = clampEven(width * scale);
  const tileHeight = clampEven(height * scale);
  return { cols, tileWidth, tileHeight, height: clampEven(tileHeight * rows) };
}

// `videos` are { path, source }. `sidebarPath` is null when the replay has no sidebar.
function buildCompositionArgs({ videos, audioPaths, sidebarPath, grid, outPath }) {
  const { cols, tileWidth, tileHeight } = grid;
  const inputs = [...videos.map((video) => video.path), ...(sidebarPath ? [sidebarPath] : []), ...audioPaths];
  const filters = videos.map(({ source }, i) => {
    const title = source?.label || source?.id || `Source ${i + 1}`;
    return `[${i}:v]${scalePadFilter(tileWidth, tileHeight, title)}[v${i}]`;
  });

  if (videos.length === 1) {
    filters.push('[v0]null[vgrid]');
  } else {
    const refs = videos.map((_, i) => `[v${i}]`).join('');
    const positions = videos.map((_, i) => `${(i % cols) * tileWidth}_${Math.floor(i / cols) * tileHeight}`);
    filters.push(`${refs}xstack=inputs=${videos.length}:layout=${positions.join('|')}:fill=black[vgrid]`);
  }
  filters.push(sidebarPath ? `[vgrid][${videos.length}:v]hstack=inputs=2[vout]` : '[vgrid]null[vout]');

  if (audioPaths.length) {
    const firstAudioInput = inputs.length - audioPaths.length;
    const refs = audioPaths.map((_, i) => `[${firstAudioInput + i}:a]`).join('');
    filters.push(`${refs}amix=inputs=${audioPaths.length}:normalize=0,alimiter=limit=0.9[aout]`);
  }

  const targetBitrateKbps = Math.max(400, Math.floor((MAX_BYTES * 8) / (BUILD_DURATION_MS / 1000) / 1000));
  return [
    ...inputs.flatMap((input) => ['-i', input]),
    '-filter_complex', filters.join(';'),
    '-map', '[vout]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', String(TARGET_FPS),
    '-b:v', `${targetBitrateKbps}k`,
    '-maxrate', `${Math.floor(targetBitrateKbps * 1.15)}k`,
    '-bufsize', `${Math.floor(targetBitrateKbps * 2)}k`,
    ...(audioPaths.length ? ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k'] : []),
    outPath,
  ];
}

module.exports = { planGrid, buildCompositionArgs };
