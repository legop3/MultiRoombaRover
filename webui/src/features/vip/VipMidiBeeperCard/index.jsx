// Vip Midi Beeper Card
// Purpose: Plays MIDI files and live MIDI input on the rover's beeper through the existing Roomba song command path.
import CardFrame from '../../../ui/CardFrame.jsx';
import FilePlaybackSection from './FilePlaybackSection.jsx';
import LiveInputSection from './LiveInputSection.jsx';
import StatusRow from './StatusRow.jsx';
import useBeeperOutput from './useBeeperOutput.js';
import useMidiFilePlayback from './useMidiFilePlayback.js';
import useMidiLiveInput from './useMidiLiveInput.js';

export default function VipMidiBeeperCard({ roverId }) {
  const beeper = useBeeperOutput(roverId);
  const live = useMidiLiveInput(beeper);
  // The beeper plays one thing at a time, so starting a file turns live input off.
  const playback = useMidiFilePlayback({ roverId, beeper, onStart: () => live.setLiveEnabled(false) });

  return (
    <CardFrame title="Midi Beeper">
      <div className="grid gap-1">
        {/* The file and live-input workspaces follow this card's width. A wide
            viewport must not force them beside each other inside a sidebar. */}
        <div className="grid grid-cols-1 gap-0.5 @[28rem]:grid-cols-2">
          <FilePlaybackSection roverId={roverId} playback={playback} />
          <LiveInputSection roverId={roverId} live={live} />
        </div>

        <section className="surface">
          <div className="space-y-0.5">
            <p className="text-sm text-slate-200 text-center">Beeper status</p>
            {/* Status stays legible as a short vertical list in slim cards, then
                returns to the normal six-value strip as soon as 28rem is available. */}
            <div className="grid grid-cols-1 gap-0.5 @xs:grid-cols-2 @[28rem]:grid-cols-6">
              <StatusRow label="Rover" value={roverId || 'none'} active={Boolean(roverId)} />
              <StatusRow label="File state" value={playback.playbackState} active={playback.playbackState === 'playing'} />
              <StatusRow label="Parts" value={playback.selectedPartIds.length || 'none'} active={playback.selectedPartIds.length > 0} />
              <StatusRow label="Live input" value={live.liveEnabled ? 'enabled' : live.midiAccessState} active={live.liveEnabled} />
              <StatusRow label="Notes sent" value={beeper.stats.sent} active={beeper.stats.sent > 0} />
              <StatusRow label="Notes skipped" value={beeper.stats.dropped} active={beeper.stats.dropped === 0} />
            </div>
            {beeper.message ? <div className="text-xs text-slate-400 text-center">{beeper.message}</div> : null}
          </div>
        </section>
      </div>
    </CardFrame>
  );
}
