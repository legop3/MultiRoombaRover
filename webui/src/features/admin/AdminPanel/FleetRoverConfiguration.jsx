import CardFrame from '../../../ui/CardFrame.jsx';
import RoverLabel from '../../rovers/RoverLabel.jsx';
import RoverConfigurationEditor from '../../../pages/admin/components/RoverConfigurationEditor.jsx';

export default function FleetRoverConfiguration({ fleet, selectedId, records, socket, onClose }) {
  if (!fleet.has(selectedId)) return null;
  const selected = fleet.get(selectedId);

  return (
    <CardFrame title={<>Configure <RoverLabel rover={selected} roverId={selectedId} /></>} color={selected?.colors?.background}
      actions={<button className="button-dark" onClick={onClose}>Close</button>} bodyClassName="grid gap-0.5 p-0.5 text-sm">
      <RoverConfigurationEditor socket={socket} record={records[selectedId]} />
    </CardFrame>
  );
}
