module.exports = function registerPermissions(register) {
  register({ key: 'rover.sound-horn', label: 'Use horn', defaultEnabled: true, description: 'Sound the rover horn.' });
  register({ key: 'rover.use-accessories', label: 'Use accessories', defaultEnabled: true, description: 'Operate rover accessories and peripheral controls.' });
  register({ key: 'rover.play-midi', aliases: ['midi', 'play midi', 'midi beeper'], label: 'Use MIDI beeper', defaultEnabled: false, description: 'Play MIDI files and live notes through the rover beeper.' });
};
