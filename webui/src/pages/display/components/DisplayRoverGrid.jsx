import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import DisplayRoverCell from './DisplayRoverCell.jsx';

import { findDriverForRover } from '../utils.js';

function rotatingSlots(entries, start, slots) {
  return Array.from({ length: Math.min(entries.length, slots) }, (_, i) => entries[(start + i) % entries.length]);
}

export default function DisplayRoverGrid({ roster = [] }) {
  const gridRef = useRef(null);
  const hasRovers = roster.length > 0;
  const [columns, setColumns] = useState(1);
  const [page, setPage] = useState(0);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    // auto-fit retains empty tracks at zero width in the resolved track list.
    // Count them so capacity depends only on the available width.
    const measure = () => setColumns(getComputedStyle(grid).gridTemplateColumns.split(/\s+/).length);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [hasRovers]);

  const occupied = [];
  const idle = [];
  for (const rover of roster) {
    const driver = findDriverForRover(rover);
    (driver ? occupied : idle).push({ rover, driver });
  }

  const capacity = columns * 2;
  const spare = capacity - occupied.length;
  const rotating = roster.length > capacity;
  const occupiedIds = JSON.stringify(occupied.map(entry => entry.rover.id));
  useEffect(() => {
    setPage(0);
    if (!rotating) return;
    const timer = setInterval(() => setPage(value => value + 1), spare > 0 ? 20000 : 8000);
    return () => clearInterval(timer);
  }, [capacity, occupiedIds, rotating, spare]);

  let visible;
  if (!rotating) {
    visible = [...occupied, ...idle];
  } else if (spare > 0) {
    visible = [...occupied, ...rotatingSlots(idle, page * spare, spare)];
  } else {
    // Give each group of drivers a turn before reserving one page for idle
    // rovers. Advance that idle selection on each pass through the drivers.
    const driverPages = Math.ceil(occupied.length / capacity);
    const cycle = driverPages + (idle.length ? 1 : 0);
    const position = page % cycle;
    const idleStart = Math.floor(page / cycle) * capacity;
    if (position === driverPages) {
      const idlePage = rotatingSlots(idle, idleStart, capacity);
      visible = [...idlePage, ...occupied.slice(0, capacity - idlePage.length)];
    } else {
      const drivers = occupied.slice(position * capacity, (position + 1) * capacity);
      const fillers = rotatingSlots(idle, idleStart, capacity - drivers.length);
      visible = [...drivers, ...fillers, ...occupied.slice(0, capacity - drivers.length - fillers.length)];
    }
  }
  return (
    <section aria-label="Rovers" className="shrink-0 overflow-hidden">
      {hasRovers ? (
        <div ref={gridRef} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10em),1fr))] gap-px bg-black">
          {visible.map(({ rover, driver }) => (
            <DisplayRoverCell key={rover.id} rover={rover} driver={driver} />
          ))}
        </div>
      ) : <div className="px-2 font-bold text-slate-400">No rovers</div>}
    </section>
  );
}
