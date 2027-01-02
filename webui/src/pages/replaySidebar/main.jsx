// Replay Sidebar Entry
// Purpose: Lets the server's replay builder draw the sidebar with data it supplies, without joining the live session.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import '../../index.css';
import { SocketProvider } from '../../core/socket/SocketContext.jsx';
import { SessionProvider } from '../../core/session/SessionContext.jsx';
import { SettingsProvider } from '../../core/settings/index.js';
import ReplaySidebar from './ReplaySidebar.jsx';

const root = createRoot(document.getElementById('root'));

// The shared components read session and settings state. Their providers stay
// empty here because socket.js does not connect on this page.
window.renderReplaySidebar = (data) => {
  flushSync(() => root.render(
    <SocketProvider>
      <SessionProvider>
        <SettingsProvider>
          <ReplaySidebar {...data} />
        </SettingsProvider>
      </SessionProvider>
    </SocketProvider>,
  ));
};
