// Shows an SSTV picture in the alert feed while it arrives, then closes itself.
import { useEffect, useRef, useState } from 'react';
import CardFrame from '../../../ui/CardFrame.jsx';

const CLOSE_AFTER_END_MS = 15000;
const COPY_LABEL_MS = 2000;
const TITLES = {
  receiving: 'Receiving SSTV',
  complete: 'SSTV received',
  lost: 'SSTV signal lost',
};
const buttonClass = 'button-dark px-1 py-0.25 text-[0.72rem]';

function toPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create image'))), 'image/png');
  });
}

function buildFileName() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  return `sstv-${date}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;
}

export default function SstvPictureCard({ picture, onClose }) {
  const { roverId, status, canvas } = picture;
  const frameRef = useRef(null);
  const [hovered, setHovered] = useState(false);
  const [copyLabel, setCopyLabel] = useState('Copy');

  useEffect(() => {
    frameRef.current.replaceChildren(canvas);
  }, [canvas]);

  useEffect(() => {
    if (status === 'receiving' || hovered) return undefined;
    const timer = setTimeout(() => onClose(roverId), CLOSE_AFTER_END_MS);
    return () => clearTimeout(timer);
  }, [status, hovered, roverId, onClose]);

  useEffect(() => {
    if (copyLabel === 'Copy') return undefined;
    const timer = setTimeout(() => setCopyLabel('Copy'), COPY_LABEL_MS);
    return () => clearTimeout(timer);
  }, [copyLabel]);

  async function copy() {
    try {
      // Safari only allows the copy if the write starts during the click, so
      // hand it the unfinished image instead of waiting for it first.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(canvas) })]);
      setCopyLabel('Copied');
    } catch {
      setCopyLabel('Copy failed');
    }
  }

  function save() {
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = buildFileName();
    link.click();
  }

  return (
    <div onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <CardFrame
        title={TITLES[status]}
        actions={(
          <>
            <button type="button" onClick={copy} className={buttonClass}>{copyLabel}</button>
            <button type="button" onClick={save} className={buttonClass}>Save</button>
            <button type="button" onClick={() => onClose(roverId)} className={buttonClass}>Close</button>
          </>
        )}
        bodyClassName="p-0.5"
      >
        <div ref={frameRef} />
      </CardFrame>
    </div>
  );
}
