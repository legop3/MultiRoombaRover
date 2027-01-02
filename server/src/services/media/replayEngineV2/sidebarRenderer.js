// Replay Sidebar Renderer
// Purpose: Screenshots the web UI's own replay sidebar page and turns the pictures into a video.
// Scope: Runs a headless browser only while a replay is being built; webui/src/pages/replaySidebar owns the appearance.
const path = require('path');
const fsp = require('fs/promises');
const { chromium } = require('playwright-core');
const config = require('../../../globals/config');
const { loadConfig } = require('../../../configuration');
const { FFMPEG_BIN, TARGET_FPS } = require('./constants');

// Installed by Fedora's chromium-headless package in the production image.
const CHROMIUM_BIN = process.env.CHROMIUM_BIN || '/usr/lib64/chromium-browser/headless_shell';
const CSS_WIDTH = 280;
const CSS_HEIGHT = 720;
// Small grids get a shorter sidebar instead of text too small to read.
const MIN_SCALE = 0.75;
const BROWSER_TIMEOUT_MS = 10000;
const IMAGE_WAIT_MS = 2000;

// The sidebar only changes when chat does. Grouping by second bounds the number of pictures.
function listFrames(chat, windowStartMs, durationMs) {
  const starts = new Set([0]);
  for (const message of chat) {
    const second = Math.ceil((message.ts - windowStartMs) / 1000) * 1000;
    if (second > 0 && second < durationMs) starts.add(second);
  }
  return [...starts].sort((a, b) => a - b).map((startMs, index, all) => ({
    durationMs: (all[index + 1] ?? durationMs) - startMs,
    chat: chat.filter((message) => message.ts <= windowStartMs + startMs),
  }));
}

async function openSidebarPage(browser, { scale, height, pixelRatio }) {
  const origin = `http://127.0.0.1:${config.port}`;
  const context = await browser.newContext({
    viewport: { width: CSS_WIDTH, height: Math.ceil(height / scale) },
    deviceScaleFactor: scale * pixelRatio,
    timezoneId: loadConfig().timezone || undefined,
  });
  // The page needs its own files and chat avatars. Nothing else may load
  // because chat text comes from users and this browser runs inside the server.
  await context.route('**/*', (route) => {
    const request = route.request();
    const allowed = request.url().startsWith(`${origin}/`) || request.resourceType() === 'image';
    return allowed ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(BROWSER_TIMEOUT_MS);
  await page.goto(`${origin}/replay-sidebar.html`);
  await page.waitForFunction(() => typeof window.renderReplaySidebar === 'function');
  return page;
}

// The layout fits the delivered `height`. `pixelRatio` adds detail for a larger archived copy.
async function renderSidebarVideo({ execFileAsync, tmpDir, title, durationMs, height, pixelRatio, windowStartMs, drivers, chat }) {
  const scale = Math.max(MIN_SCALE, height / CSS_HEIGHT);
  const frames = listFrames(chat, windowStartMs, durationMs);
  const playlist = [];
  const browser = await chromium.launch({ executablePath: CHROMIUM_BIN, timeout: BROWSER_TIMEOUT_MS });
  try {
    const page = await openSidebarPage(browser, { scale, height, pixelRatio });
    const draw = (messages) => page.evaluate((data) => window.renderReplaySidebar(data), { title, drivers, chat: messages });
    // Draw everything once so avatars are loaded before the first picture is taken.
    await draw(chat);
    await page.waitForLoadState('networkidle', { timeout: IMAGE_WAIT_MS }).catch(() => {});
    for (const [index, frame] of frames.entries()) {
      const framePath = path.join(tmpDir, `sidebar-${index}.png`);
      await draw(frame.chat);
      await page.screenshot({ path: framePath });
      playlist.push(`file '${framePath}'`, `duration ${(frame.durationMs / 1000).toFixed(3)}`);
    }
  } finally {
    await browser.close();
  }
  // ffmpeg's concat format ignores the final duration unless its file is repeated.
  playlist.push(playlist.at(-2));

  const listPath = path.join(tmpDir, 'sidebar.txt');
  const sidebarPath = path.join(tmpDir, 'sidebar.mp4');
  await fsp.writeFile(listPath, `ffconcat version 1.0\n${playlist.join('\n')}\n`);
  await execFileAsync(FFMPEG_BIN, [
    '-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listPath,
    '-vf', `fps=${TARGET_FPS},crop=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p`, '-t', (durationMs / 1000).toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', sidebarPath,
  ]);
  return sidebarPath;
}

module.exports = { renderSidebarVideo };
