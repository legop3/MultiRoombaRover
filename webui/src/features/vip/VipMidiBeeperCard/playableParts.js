// Playable Parts
// Purpose: Turns MIDI tracks and channels into the selectable musical parts shown to the user.

function buildPartSourceLabel(track, channelInfo) {
  const trackName = String(track?.name || '').trim();
  const trackLabel = trackName || `Track ${Number(track?.index || 0) + 1}`;
  const channelLabel = channelInfo?.label || `Ch ${Number(channelInfo?.channel || 0) + 1}`;
  return `${trackLabel} - ${channelLabel}`;
}

export function buildPlayableParts(tracks = []) {
  const parts = [];

  tracks.forEach((track) => {
    (track.channels || []).forEach((channelInfo) => {
      const notes = (track.notes || []).filter((note) => Number(note.channel) === Number(channelInfo.channel));
      if (!notes.length) return;
      const trackName = String(track?.name || '').trim();
      const partNumber = parts.length + 1;
      const visibleLabel = trackName ? `Part ${partNumber}: ${trackName}` : `Part ${partNumber}`;

      /*
        A "part" is the user-facing musical unit. Internally it is still the
        MIDI file's track+channel pair, because that is the only reliable way to
        separate instruments across the inconsistent MIDI files people upload.
      */
      parts.push({
        id: `${track.index}:${channelInfo.channel}`,
        trackIndex: track.index,
        channel: channelInfo.channel,
        label: visibleLabel,
        sourceLabel: buildPartSourceLabel(track, channelInfo),
        shortLabel: `${Number(track.index) + 1}.${Number(channelInfo.channel) + 1}`,
        noteCount: notes.length,
        minNote: channelInfo.minNote,
        maxNote: channelInfo.maxNote,
        averageNote: channelInfo.averageNote,
        isPercussion: Boolean(channelInfo.isPercussion),
        role: inferPartRole(channelInfo),
        notes: notes.map((note) => ({
          ...note,
          partId: `${track.index}:${channelInfo.channel}`,
        })),
      });
    });
  });

  return parts.sort((a, b) => {
    if (a.isPercussion !== b.isPercussion) return a.isPercussion ? 1 : -1;
    return b.noteCount - a.noteCount || a.trackIndex - b.trackIndex || a.channel - b.channel;
  });
}

function inferPartRole(channelInfo) {
  if (channelInfo?.isPercussion) return 'drums';
  const average = Number(channelInfo?.averageNote) || 0;
  const max = Number(channelInfo?.maxNote) || 0;

  /*
    MIDI files do not reliably tell us instrument intent, so this is deliberately
    heuristic. Low average pitch behaves well as bass, high maximum pitch often
    carries melody, and everything else becomes harmony/fill material.
  */
  if (average > 0 && average < 52) return 'bass';
  if (max >= 72 || average >= 64) return 'melody';
  return 'harmony';
}

export function getDefaultSelectedPartIds(parts = []) {
  const playable = Array.isArray(parts) ? parts : [];
  const pitchedParts = playable.filter((part) => !part.isPercussion);
  const candidates = pitchedParts.length ? pitchedParts : playable;

  /*
    Default to a small, useful ensemble instead of everything. Dense MIDI files
    can overwhelm a one-note Roomba beeper, so selecting the largest pitched
    parts gives the user a recognizable starting point while keeping drums off
    unless the file has nothing else.
  */
  return candidates.slice(0, 6).map((part) => part.id);
}

export function getPresetPartIds(parts = [], preset = 'default') {
  const playable = Array.isArray(parts) ? parts : [];
  const pitchedParts = playable.filter((part) => !part.isPercussion);
  const source = pitchedParts.length ? pitchedParts : playable;

  switch (preset) {
    case 'none':
      return [];
    case 'all-pitched':
      return source.map((part) => part.id);
    case 'bass': {
      const sorted = [...source].sort((a, b) => a.averageNote - b.averageNote || b.noteCount - a.noteCount);
      return sorted.slice(0, 2).map((part) => part.id);
    }
    case 'melody': {
      const sorted = [...source].sort((a, b) => b.averageNote - a.averageNote || b.noteCount - a.noteCount);
      return sorted.slice(0, 3).map((part) => part.id);
    }
    default:
      return getDefaultSelectedPartIds(playable);
  }
}
