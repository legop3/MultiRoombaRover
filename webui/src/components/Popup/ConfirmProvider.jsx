// Confirmation Provider
// Purpose: Shows one shared confirmation popup for every useConfirm caller.
// Scope: Resolves the caller's promise with the choice; callers own the confirmed action.
import { useCallback, useRef, useState } from 'react';
import Popup from './index.jsx';
import { ConfirmContext } from './useConfirm.js';

export default function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const resolveRef = useRef(null);

  const settle = useCallback((confirmed) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setRequest(null);
  }, []);

  const confirm = useCallback((message, confirmLabel = 'Confirm') => new Promise((resolve) => {
    // A replaced request counts as cancelled so its caller is never left waiting.
    resolveRef.current?.(false);
    resolveRef.current = resolve;
    setRequest({ message, confirmLabel });
  }), []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request ? (
        <Popup title="Are you sure?" size="sm" onClose={() => settle(false)} bodyClassName="space-y-1 p-1 text-sm">
          <p className="wrap-break-word">{request.message}</p>
          <div className="flex justify-end gap-0.5">
            <button type="button" autoFocus className="button-dark" onClick={() => settle(false)}>Cancel</button>
            <button type="button" className="button-danger" onClick={() => settle(true)}>{request.confirmLabel}</button>
          </div>
        </Popup>
      ) : null}
    </ConfirmContext.Provider>
  );
}
