// Lamp Tile
// Purpose: One room light or switch with its colour choices.
import { classNames } from '../../lib/classNames.js';
import StatusBadge from './StatusBadge.jsx';

const COLOR_SWATCHES = Object.freeze([
  { id: 'white', label: 'White', hex: '#ffffff', action: 'white' },
  { id: 'red', label: 'Red', hex: '#ff0000' },
  { id: 'green', label: 'Green', hex: '#00ff00' },
  { id: 'cyan', label: 'Cyan', hex: '#00c7be' },
  { id: 'blue', label: 'Blue', hex: '#0000ff' },
  { id: 'purple', label: 'Purple', hex: '#bf5af2' },
]);

function buildTileStyle(entity, { unavailable, isOn, supportsColor }) {
  if (unavailable) return undefined;
  if (!isOn) return undefined;
  const colorHex = supportsColor ? entity.colorHex : null;
  if (!colorHex) return undefined;

  // The server owns Home Assistant color-format conversion and exposes a CSS
  // hex string. React only uses it as a display value here, which keeps browser
  // rendering decoupled from HA-specific rgb/hs attribute shapes.
  return {
    backgroundColor: colorHex,
    borderColor: 'rgba(255,255,255,0.38)',
  };
}

function LampSwatch({ entity, swatch, disabled, onSetColor, onSetWhite }) {
  const handleClick = (event) => {
    // Swatches live inside a tile that toggles the lamp when clicked. Stop the
    // event here so choosing a color is a single, unambiguous action instead of
    // setting color and then also toggling the lamp off.
    event.stopPropagation();
    if (disabled) return;

    // White gets its own server action because Home Assistant white/temperature
    // mode is not the same as sending pure RGB white on many smart bulbs.
    if (swatch.action === 'white') {
      onSetWhite(entity.id).catch(() => {});
      return;
    }
    onSetColor(entity.id, swatch.hex).catch(() => {});
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      onKeyDown={(event) => {
        // Keyboard activation on a swatch should follow the same isolation rule
        // as pointer clicks: the swatch owns color selection, the tile owns
        // lamp toggling.
        event.stopPropagation();
      }}
      disabled={disabled}
      title={`${swatch.label} ${entity.name || entity.id}`}
      aria-label={`Set ${entity.name || entity.id} to ${swatch.label}`}
      className={classNames(
        // The tile background already shows the Home Assistant-reported color,
        // so swatches are plain presets rather than a selected-state indicator.
        'h-5 w-6 shrink-0 rounded-xs border border-white/80 transition-transform disabled:cursor-not-allowed disabled:opacity-40',
        !disabled && 'hover:scale-110 hover:border-white',
      )}
      style={{ backgroundColor: swatch.hex }}
    />
  );
}

export default function LampTile({ entity, connected, controlsLocked, onToggle, onSetColor, onSetWhite }) {
  const unavailable = entity.state === 'unavailable' || !entity.available;
  const isOn = entity.state === 'on';
  const supportsColor = entity.type === 'light' && entity.supportsColor;
  const statusTone = unavailable ? 'warn' : isOn ? 'success' : 'muted';
  const statusLabel = unavailable ? 'Unavailable' : isOn ? 'On' : 'Off';
  const disableToggle = controlsLocked || !connected || unavailable;
  const disableColor = disableToggle || !supportsColor;
  const tileStyle = buildTileStyle(entity, { unavailable, isOn, supportsColor });
  const tileTone = unavailable
    ? 'border-slate-800 bg-slate-950 text-slate-500'
    : controlsLocked
    ? 'border-amber-700/60 bg-amber-950/70 text-amber-100'
    : isOn
    ? 'border-emerald-700/70 bg-emerald-900 text-white'
    : 'border-neutral-700 bg-neutral-950 text-slate-300';

  const handleTileToggle = () => {
    if (disableToggle) return;
    onToggle(entity.id);
  };

  const handleTileKeyDown = (event) => {
    // The outer element is intentionally the interactive tile because HTML
    // cannot validly nest the color swatch buttons inside another button. Giving
    // the tile button-like keyboard behavior keeps the larger click target
    // accessible while preserving real buttons for swatches.
    if (disableToggle) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    handleTileToggle();
  };

  return (
    <div
      role="button"
      tabIndex={disableToggle ? -1 : 0}
      onClick={handleTileToggle}
      onKeyDown={handleTileKeyDown}
      aria-disabled={disableToggle}
      className={classNames(
        // The parent grid owns row and column sizing so the room-controls panel
        // never sprawls wider than three lamps per row. The tile only keeps a
        // zero minimum lets a pair of tiles share a narrow desktop card. The
        // internal title truncation and wrapping swatches preserve readability.
        'flex min-w-0 flex-col gap-0.5 rounded-sm border px-0.5 py-0.5 transition-colors',
        disableToggle ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:border-white/60',
        tileTone,
      )}
      style={tileStyle}
      title={`${isOn ? 'Turn off' : 'Turn on'} ${entity.name || entity.id}`}
    >
      <div className="-mx-0.5 -mt-0.5 grid min-h-5 grid-cols-[minmax(0,1fr)_auto] items-center gap-0.5 rounded-t bg-black/45 px-0.5 py-0.5 text-left text-white">
        <span className="min-w-0 truncate text-[0.78rem] font-semibold leading-none">
          {entity.name || entity.id}
        </span>
        <span className="flex items-center gap-0.5">
          <StatusBadge label={statusLabel} tone={statusTone} />
          {!connected ? <span className="text-[0.65rem] font-semibold text-amber-200">Offline</span> : null}
        </span>
      </div>
      {supportsColor ? (
        <div className="flex flex-wrap justify-center gap-0.5">
          {COLOR_SWATCHES.map((swatch) => (
            <LampSwatch
              key={swatch.id}
              entity={entity}
              swatch={swatch}
              disabled={disableColor}
              onSetColor={onSetColor}
              onSetWhite={onSetWhite}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
