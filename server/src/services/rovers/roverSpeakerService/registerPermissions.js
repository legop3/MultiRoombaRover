module.exports = function registerPermissions(register) {
  register({ key: 'rover.transmit-microphone', aliases: ['mic', 'microphone', 'push to talk'], label: 'Use rover mic', defaultEnabled: false, description: 'Transmit microphone audio through the rover.' });
  register({ key: 'rover.play-audio-file', aliases: ['file playback', 'play audio', 'audio file'], label: 'Play audio files', defaultEnabled: false, description: 'Play an uploaded audio file through the rover speaker.' });
  register({ key: 'rover.send-sstv', aliases: ['sstv', 'slow scan'], label: 'Send SSTV', defaultEnabled: true, description: 'Send a rover camera snapshot through the rover speaker as SSTV.' });
};
