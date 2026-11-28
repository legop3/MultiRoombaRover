// Server TTS service
// Purpose: Owns provider registration, capability metadata, and audio transport.
// Scope: Providers only synthesize; this service decides how their streams are used.
const { spawn } = require('child_process');
const fs = require('fs');
const logger = require('../../globals/logger').child('ttsService');
const roverManager = require('../roverManager');
const { issueCommand } = require('../commandService');
const providerDefinitions = [require('./providers/chromegtts'), require('./providers/espeak'), require('./providers/flite')];
const providers = new Map(providerDefinitions.map((provider) => [provider.id, provider]));
const active = new Map();

function getProvider(engine) {
  const value = String(engine || '').toLowerCase();
  return providerDefinitions.find((provider) => provider.aliases.includes(value)) || providers.get('chromegtts');
}

function getCapabilities() {
  return providerDefinitions.map(({ id, label, options }) => ({ id, label, options }));
}

function streamToRover(roverId, payload) {
  const record = roverManager.rovers.get(roverId);
  const url = record?.meta?.media?.tts?.streamUrl;
  if (!url) throw new Error('rover TTS stream unavailable');
  active.get(roverId)?.kill('SIGTERM');
  const provider = getProvider(payload.engine);
  const source = provider.createStream(payload);
  const publisher = spawn('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', '-f', 'rtsp', '-rtsp_transport', 'tcp', url], { stdio: ['pipe', 'ignore', 'pipe'] });
  active.set(roverId, publisher);
  source.stdout.pipe(publisher.stdin);
  const cleanup = () => { if (active.get(roverId) === publisher) active.delete(roverId); };
  source.on('error', cleanup); source.on('close', cleanup); publisher.on('close', cleanup);
  source.stderr.on('data', (data) => logger.warn('TTS provider error', { roverId, provider: provider.id, error: String(data).trim() }));
}

function renderToFile(payload, filePath) {
  return new Promise((resolve, reject) => {
    const source = getProvider(payload.engine).createStream(payload);
    const output = fs.createWriteStream(filePath);
    let error = '';
    source.stderr.on('data', (data) => { error += String(data); });
    source.stdout.pipe(output);
    source.on('error', reject);
    source.on('close', (code) => code === 0 ? resolve() : reject(new Error(`TTS provider exited ${code}: ${error.trim()}`)));
  });
}

function speakToRover(roverId, rawPayload) {
  const payload = { ...rawPayload, engine: getProvider(rawPayload.engine).id };
  streamToRover(roverId, payload);
  issueCommand(roverId, { type: 'tts', tts: { ...payload, serverGenerated: true, speak: true } });
}

module.exports = { getCapabilities, speakToRover, renderToFile };
