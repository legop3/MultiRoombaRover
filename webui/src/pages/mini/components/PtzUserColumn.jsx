// PTZ User Column
// Purpose: Shows who is driving the PTZ camera as one large rotated name.
import { useLayoutEffect, useRef, useState } from 'react';
import AutoFitText from '../../../ui/AutoFitText.jsx';

export default function PtzUserColumn({ label }) {
  const columnRef = useRef(null);
  const [columnSize, setColumnSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const column = columnRef.current;
    if (!column) return undefined;

    const updateSize = () => {
      /*
        The label box is measured before rotation, so the blue column's screen
        height becomes the label's unrotated width, and the blue column's screen
        width becomes the label's unrotated height. That swapped geometry is the
        key difference from normal horizontal auto-fit text.
      */
      setColumnSize({
        width: column.clientWidth,
        height: column.clientHeight,
      });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(column);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={columnRef} className="relative flex h-full w-full min-w-0 items-center justify-center overflow-hidden bg-sky-600 text-white">
      {/*
        The mini page is intended for glanceable room displays, so the PTZ user
        gets the same right-side identity treatment as rover metadata while
        letting the blue column absorb any extra horizontal room after the
        full-height PTZ video takes the camera-shaped part of the viewport.
      */}
      {columnSize.width > 16 && columnSize.height > 16 ? (
        <div
          className="absolute left-1/2 top-1/2 origin-center -translate-x-1/2 -translate-y-1/2 rotate-90 px-2 text-center leading-none"
          style={{
            width: `${columnSize.height - 16}px`,
            height: `${columnSize.width - 16}px`,
          }}
        >
          {/*
            This fitter checks both text width and text height before rotation.
            After rotation, that means the username fits both the vertical
            reading length and the visible thickness of the blue column.
          */}
          <AutoFitText fitHeight className="font-black text-white" minSize={16}>
            {label}
          </AutoFitText>
        </div>
      ) : null}
    </div>
  );
}
