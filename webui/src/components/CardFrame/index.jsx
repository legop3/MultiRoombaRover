import { Resizable } from 're-resizable';
import { useSessionSelector } from '../../context/SessionContext.jsx';
import { useSettingsNamespace } from '../../settings/index.js';

// Utilities
function cx(...values) {
  return values.filter(Boolean).join(' ');
}

// Color helpers
function hexToRgb(hex) {
  const raw = String(hex || '').trim();
  const normalized = raw.startsWith('#') ? raw.slice(1) : raw;
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(normalized)) return null;
  const expanded =
    normalized.length === 3
      ? normalized
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : normalized;
  return {
    r: Number.parseInt(expanded.slice(0, 2), 16),
    g: Number.parseInt(expanded.slice(2, 4), 16),
    b: Number.parseInt(expanded.slice(4, 6), 16),
  };
}

function rgba(rgb, alpha) {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

// re-resizable exposes eight independent handles; `resizable` selects any
// combination. Keys match re-resizable's `enable` object.
const RESIZE_HANDLE_KEYS = [
  'top',
  'right',
  'bottom',
  'left',
  'topRight',
  'bottomRight',
  'bottomLeft',
  'topLeft',
];

// Persisted sizes for every resizable card share one `cardframe` storage section,
// keyed per card; `resizableKey` provides the stable id used as the storage key.
const CARDFRAME_SETTINGS_NAMESPACE = 'cardframe';

// re-resizable's eight handles split by which axis they resize; used to persist
// + restore only axes that are actually resizable.
const WIDTH_RESIZE_KEYS = ['left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
const HEIGHT_RESIZE_KEYS = ['top', 'bottom', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];

function toResizeEnable(resizable) {
  const enable = Object.fromEntries(RESIZE_HANDLE_KEYS.map((key) => [key, false]));
  if (resizable === true) {
    for (const key of RESIZE_HANDLE_KEYS) enable[key] = true;
    return enable;
  }
  if (Array.isArray(resizable)) {
    for (const side of resizable) {
      if (Object.prototype.hasOwnProperty.call(enable, side)) enable[side] = true;
    }
    return enable;
  }
  if (resizable && typeof resizable === 'object') {
    for (const key of RESIZE_HANDLE_KEYS) {
      if (resizable[key]) enable[key] = true;
    }
    return enable;
  }
  return enable;
}

function readSavedSize(saved) {
  const width = Number(saved?.width);
  const height = Number(saved?.height);
  const size = {};
  if (Number.isFinite(width) && width > 0) size.width = width;
  if (Number.isFinite(height) && height > 0) size.height = height;
  return Object.keys(size).length ? size : null;
}

// Component
export default function CardFrame({
  title = '',
  meta = null,
  actions = null,
  color = null,
  hideHeader = false,
  stickyHeader = false,
  className = '',
  headerClassName = '',
  bodyClassName = '',
  fillHeight = false,
  clipOverflow = true,
  resizable = false,
  resizableKey = null,
  minWidth = 0,
  minHeight = 0,
  defaultHeight = null,
  defaultWidth = '100%',
  maxWidth = '100%',
  maxHeight,
  children,
}) {
  const showHeader = !hideHeader && (title || meta != null || actions);
  // Per-card persisted size; hook is always called (provider is app-wide) even
  // when `resizable` is off so hook order stays stable.
  const { value: savedSizes, status: settingsStatus, save: saveSize } = useSettingsNamespace(
    CARDFRAME_SETTINGS_NAMESPACE,
    {},
  );
  const greenMode = useSessionSelector((state) => Boolean(state.session?.greenMode));
  const ownRoverColor = useSessionSelector((state) => {
    const roverId = String(state.session?.assignment?.roverId || '').trim();
    if (!roverId) return null;
    const roster = Array.isArray(state.session?.roster) ? state.session.roster : [];
    const rover = roster.find((entry) => String(entry?.id) === roverId);
    return rover?.color || null;
  });

  // Callers can supply a structural accent, while ordinary cards continue to
  // inherit the assigned rover's color without needing to know session state.
  const accentRgb = hexToRgb(color || ownRoverColor);

  const cardStyle = greenMode
    ? { borderColor: '#008a35' }
    : accentRgb
      ? { borderColor: rgba(accentRgb, 0.3) }
      : undefined;

  const headerStyle = greenMode
    ? { borderColor: '#008a35' }
    : accentRgb
    ? {
        // The header divider uses the same accent as the outside border. This
        // makes the color describe the complete CardFrame rather than looking
        // like an unrelated tint applied only behind its title.
        borderColor: rgba(accentRgb, 0.3),
        backgroundImage: `linear-gradient(90deg, ${rgba(accentRgb, 0.2)} 100%)`,
      }
    : undefined;

  // Cards are reused in full-width pages, mobile stacks, and narrow desktop
  // sidebars. Making the card itself a query container lets its contents
  // respond to the space they actually receive instead of the viewport,
  // which may be wide while a sidebar card is only a few hundred pixels.
  const cardClassName = cx(
    'panel-section @container border border-neutral-500/60 bg-neutral-900',
    clipOverflow ? 'overflow-hidden' : 'overflow-visible',
    // `fillHeight` needs a flex column + `min-height:0` to let inner
    // `flex-1 min-h-0` children scroll. `h-full` (`height:100%`) restores the
    // card's height in a sized parent ONLY when NOT `resizable`; re-resizable
    // sets an explicit pixel `height`, which `h-full` would fight.
    fillHeight && 'flex min-h-0 flex-col',
    fillHeight && !resizable && 'h-full',
    className,
  );

  const header = showHeader ? (
    // Header row
    <header
      className={cx(
        'flex items-center justify-between gap-0.5 border-b border-neutral-500/50 bg-slate-800 px-0.5 py-0.5',
        // Sticky headings are opt-in because many CardFrames are short or
        // live inside independently scrolling panes. Keeping the behavior
        // on the shared component gives long cards a consistent title bar
        // without changing the layout of existing callers.
        stickyHeader && 'sticky top-0 z-10',
        // 'flex items-center justify-between gap-0.5 border-b border-neutral-500/50 bg-linear-to-r from-neutral-800 via-neutral-700 to-neutral-600 px-0.5 py-0.5',
        headerClassName,
      )}
      style={headerStyle}
    >
      <div className="flex min-w-0 items-center gap-0.5">
        {title ? (
          <p className={cx('m-0  font-semibold leading-none', greenMode ? 'text-lime-400' : 'text-neutral-50')}>
            {title}
          </p>
        ) : null}
        {meta != null ? <span className="text-[0.68rem] font-medium leading-none text-neutral-200">{meta}</span> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center justify-end gap-0.5">{actions}</div> : null}
    </header>
  ) : null;

  const body = (
    <div
      className={cx(fillHeight && 'flex flex-1 min-h-0 flex-col', bodyClassName)}
    >
      {children}
    </div>
  );
  const content = (
    <>
      {header}
      {body}
    </>
  );

  if (!resizable) {
    return (
      <section className={cardClassName} style={cardStyle}>
        {content}
      </section>
    );
  }

  // Opt-in resizable card. Per-card size is persisted in one shared `cardframe`
  // settings section keyed by `resizableKey`.
  const enable = toResizeEnable(resizable);
  const storageKey = resizableKey || title || 'card';
  // Only persist + restore axes that are actually resizable. A `bottom`-only
  // card must NOT save/restore px `width`, and `maxWidth: '100%'` keeps a
  // saved size from overflowing a narrower container (e.g. desktop -> mobile).
  const canResizeWidth = WIDTH_RESIZE_KEYS.some((k) => enable[k]);
  const canResizeHeight = HEIGHT_RESIZE_KEYS.some((k) => enable[k]);
  const savedSize = readSavedSize(savedSizes?.[storageKey]);
  const savedWidth = canResizeWidth ? savedSize?.width : undefined;
  const savedHeight = canResizeHeight ? savedSize?.height : undefined;
  // `defaultHeight` (px/%/CSS length) sets the initial height before any saved
  // size; cards in an unconstrained stack need a definite height so inner
  // `flex-1 min-h-0` content scrolls and siblings reflow when it is resized.
  // `width` is always `100%` here; only an actually width-resizable card with a
  // saved px width overrides it (still clamped by `maxWidth: '100%'`).
  const defaultSize = {
    width: savedWidth ?? defaultWidth,
    height: savedHeight ?? defaultHeight ?? 'auto',
  };
  // re-resizable handles are invisible by default; tag enabled handles so a
  // small always-visible grip + correct resize cursor can be styled.
  const handleClasses = Object.fromEntries(
    RESIZE_HANDLE_KEYS.filter((key) => enable[key]).map((key) => [
      key,
      `cardframe-resize-grip cardframe-resize-grip-${key}`,
    ]),
  );

  return (
    <Resizable
      // Remount when settings finish loading (to apply persisted size); re-resizable
      // is otherwise uncontrolled and already holds the live dragged size. `storageKey`
      // is constant per card, so `settingsStatus` is the only thing worth keying on.
      key={settingsStatus}
      as="section"
      className={cx(cardClassName, 'cardframe-resizable')}
      style={cardStyle}
      enable={enable}
      defaultSize={defaultSize}
      maxWidth={maxWidth}
      maxHeight={maxHeight}
      minWidth={minWidth}
      minHeight={minHeight}
      handleClasses={handleClasses}
      // Persist actual rendered size; `offsetWidth/Height` are integer px.
      // Only resizable axes are stored (`offsetWidth` is captured too but
      // ignored for `bottom`-only cards so width is never clobbered).
      onResizeStop={(event, direction, ref) => {
        if (!storageKey) return;
        const next = {};
        if (canResizeWidth) next.width = Math.round(ref.offsetWidth);
        if (canResizeHeight) next.height = Math.round(ref.offsetHeight);
        if (Object.keys(next).length === 0) return;
        saveSize({ [storageKey]: next });
      }}
    >
      {content}
    </Resizable>
  );
}
