// Popup
// Purpose: Provides the one fullscreen overlay shell shared by every popup, notice, and blocking gate.
// Scope: Owns backdrop, stacking, sizing, and dismissal; callers own content and open state.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import CardFrame from '../CardFrame/index.jsx';

// Page and HUD content uses z-indexes up to 110, so popups start above it. Alert
// toasts (z-250) and the connection pill (z-350) sit between these layers.
const LAYERS = {
  normal: 'z-200',
  gate: 'z-300',
  notice: 'z-400',
  critical: 'z-2000',
};

const SIZES = {
  sm: 'w-full max-w-sm',
  md: 'w-full max-w-md',
  lg: 'w-full max-w-2xl',
  xl: 'w-full max-w-4xl',
  fit: 'max-w-full',
  full: 'h-full w-full',
};

/*
  Without `onClose` a popup cannot be dismissed. `interactive={false}` is for
  timed notices that must not block the page. `frameless` replaces the single
  card with a scrolling page for several cards. Other props go to CardFrame.
*/
export default function Popup({
  title = '',
  ariaLabel = title,
  size = 'md',
  layer = 'normal',
  backdrop = 'dim',
  onClose = null,
  interactive = true,
  frameless = false,
  actions = null,
  className = '',
  bodyClassName = 'p-0.5',
  children,
  ...cardProps
}) {
  const popupRef = useRef(null);

  useEffect(() => {
    // Escape is only heard while focus is inside. Leave an autoFocus child alone.
    if (interactive && !popupRef.current.contains(document.activeElement)) popupRef.current.focus();
  }, [interactive]);

  return createPortal(
    <div
      ref={popupRef}
      role={interactive ? 'dialog' : 'status'}
      aria-modal={interactive || undefined}
      aria-label={ariaLabel || undefined}
      tabIndex={interactive ? -1 : undefined}
      className={`fixed inset-0 flex text-slate-100 outline-hidden ${LAYERS[layer]} ${
        backdrop === 'solid' ? 'bg-black' : 'bg-black/75'
      } ${interactive ? '' : 'pointer-events-none'} ${
        frameless ? 'flex-col overflow-y-auto p-0.5' : 'items-center justify-center p-1'
      }`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose?.();
      }}
      onClick={(event) => {
        // Clicks inside the card bubble here too; only the backdrop itself closes.
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      {frameless ? children : (
        <div className={`flex max-h-full min-w-0 flex-col ${SIZES[size]}`}>
          <CardFrame
            {...cardProps}
            title={title}
            actions={onClose ? (
              <>
                {actions}
                <button type="button" className="button-dark" onClick={() => onClose()}>Close</button>
              </>
            ) : actions}
            fillHeight={size === 'full'}
            // CardFrame is normally a size container, which cannot shrink to fit
            // its own content, so the fit size has to opt out.
            className={`flex min-h-0 flex-col shadow-2xl ${size === 'fit' ? '@container-normal' : ''} ${className}`}
            headerClassName="shrink-0"
            bodyClassName={`min-h-0 overflow-y-auto ${bodyClassName}`}
          >
            {children}
          </CardFrame>
        </div>
      )}
    </div>,
    document.body,
  );
}
