// Rover Queues Panel
// Purpose: Shows this server's rover queues with the queues of linked servers underneath.
import { useState } from 'react';
import { ExternalInstancesCompact, InterInstancePopup } from '../instances/InterInstancePanel/index.jsx';
import RoverQueueCard from './RoverQueueCard.jsx';

export default function RoverQueuesPanel({ title }) {
  const [browserOpen, setBrowserOpen] = useState(false);
  return (
    <>
      <RoverQueueCard title={title}>
        <ExternalInstancesCompact onBrowse={() => setBrowserOpen(true)} />
      </RoverQueueCard>
      {browserOpen ? <InterInstancePopup onClose={() => setBrowserOpen(false)} /> : null}
    </>
  );
}
