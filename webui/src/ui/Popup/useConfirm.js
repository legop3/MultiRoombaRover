// Confirmation Hook
// Purpose: Gives any component a promise-based replacement for the browser confirm dialog.
// Scope: Exposes the context only; ConfirmProvider owns the visible popup.
import { createContext, useContext } from 'react';

export const ConfirmContext = createContext(null);

// Usage: if (!await confirm('Reboot this rover?', 'Reboot')) return;
export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider');
  return confirm;
}
