// Diagnostics Section
// Purpose: Shows raw controller values and the outputs they map to.
import { NUMBER_FORMAT } from './constants.js';

export default function DiagnosticsSection({ pad, outputs }) {
  return (
    <details className="mx-auto w-full max-w-lg rounded-sm bg-neutral-900/70 px-1.5 py-1 text-xs text-white">
      <summary className="cursor-pointer text-sm font-semibold text-white">Advanced diagnostics</summary>
      <div className="mt-1 space-y-1">
      <p className="text-white">Raw axes</p>
      <div className="grid grid-cols-2 gap-1">
        {pad.axes.map((value, index) => (
          <span key={`axis-${index}`} className="font-mono text-white">
            A{index}: {NUMBER_FORMAT.format(value)}
          </span>
        ))}
      </div>
      <p className="text-white">Raw buttons</p>
      <div className="grid grid-cols-2 gap-1">
        {pad.buttons.map((btn, index) => (
          <span key={`btn-${index}`} className="font-mono text-white">
            B{index}: {NUMBER_FORMAT.format(btn.value)} {btn.pressed ? '●' : ''}
          </span>
        ))}
      </div>
      {outputs && (
        <>
          <p className="text-white">Mapped outputs</p>
          <div className="grid grid-cols-2 gap-1">
            <span className="font-mono text-white">
              Drive: {NUMBER_FORMAT.format(outputs.driveVector.x)},{' '}
              {NUMBER_FORMAT.format(outputs.driveVector.y)}
            </span>
            <span className="font-mono text-white">
              Camera: {NUMBER_FORMAT.format(outputs.cameraAxis)}
            </span>
            <span className="font-mono text-white">
              Main: {NUMBER_FORMAT.format(outputs.auxAxis.main)}
            </span>
            <span className="font-mono text-white">
              Side: {NUMBER_FORMAT.format(outputs.auxAxis.side)}
            </span>
          </div>
        </>
      )}
      </div>
    </details>
  );
}
