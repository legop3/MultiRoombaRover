// Collects the SSTV picture currently shown for each rover.
import { useCallback, useEffect, useState } from 'react';
import { onSstv } from './sstvEvents.js';

export default function useSstvPictures() {
  const [pictures, setPictures] = useState([]);

  useEffect(() => {
    // Rows are drawn straight to a canvas so live painting never re-renders the feed.
    const canvases = new Map();
    return onSstv(({ type, roverId, y, pixels, complete }) => {
      if (type === 'start') {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        canvas.className = 'block aspect-4/3 w-full rounded-sm bg-black';
        canvases.set(roverId, canvas);
        setPictures((current) => [
          ...current.filter((entry) => entry.roverId !== roverId),
          { roverId, status: 'receiving', canvas },
        ]);
      } else if (type === 'rows') {
        canvases.get(roverId)?.getContext('2d').putImageData(new ImageData(pixels, 320), 0, y);
      } else if (canvases.delete(roverId)) {
        setPictures((current) => current.map((entry) => (
          entry.roverId === roverId ? { ...entry, status: complete ? 'complete' : 'lost' } : entry
        )));
      }
    });
  }, []);

  const closePicture = useCallback((roverId) => {
    setPictures((current) => current.filter((entry) => entry.roverId !== roverId));
  }, []);
  return { pictures, closePicture };
}
