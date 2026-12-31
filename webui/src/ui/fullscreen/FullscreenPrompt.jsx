// Fullscreen Prompt
// Purpose: Suggests fullscreen to mobile drivers, or explains the iOS home-screen alternative.
// Scope: Presentation only; useFullscreenPrompt owns visibility and the fullscreen request.
import Popup from '../Popup/index.jsx';

export default function FullscreenPrompt({ visible, mode, onEnterFullscreen, onDismiss }) {
  if (!visible) return null;
  const isIOSMode = mode === 'pwa-hint';

  return (
    <Popup title="Better in fullscreen!" size="sm" onClose={onDismiss} bodyClassName="space-y-0.5 p-1 text-sm">
      {isIOSMode ? (
        <p className="text-slate-300">
          For fullscreen on iOS, open Safari's share menu and pick <strong>Add to Home Screen</strong>. Launching from
          the home screen then makes it fullscreen.
        </p>
      ) : (
        <p className="text-slate-300">
          Enable fullscreen to free up more space for the video feed and controls. You can exit fullscreen at any time
          via the system back or home gesture.
        </p>
      )}
      <p className="surface-muted text-center text-xs text-blue-300">This will only show once just to let you know. There is a fullscreen button in the bottom right for later use.</p>
      <div className="flex justify-end gap-0.5 pt-1">
        <button type="button" className="button-dark px-3 py-1" onClick={onDismiss}>
          {isIOSMode ? 'Got it' : 'Not now'}
        </button>
        {!isIOSMode && (
          <button type="button" className="button-dark px-3 py-1" onClick={onEnterFullscreen}>
            Enter fullscreen
          </button>
        )}
      </div>
    </Popup>
  );
}
