// WebUI Bootstrap Entry
// Purpose: Boots the React application and mounts global providers/router roots. Scope: Defines top-level route wiring and root render lifecycle for the browser app.
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Route, RouterProvider, Routes } from 'react-router-dom'
import './index.css'
// Theme artwork is a separate style concern from global component utilities. Loading its dedicated
// entrypoint here keeps every route consistent without returning theme definitions to index.css.
import './ui/themes/styles/index.css'
import DriverPageRoot from './pages/driver/DriverPageRoot.jsx'
import { SocketProvider } from './core/socket/SocketContext.jsx'
import { SessionProvider } from './core/session/SessionContext.jsx'
import { TelemetryProvider } from './core/telemetry/TelemetryContext.jsx'
import { ChatProvider } from './core/chat/ChatContext.jsx'
import SpectatorApp from './pages/spectator/SpectatorAppRoot.jsx'
import MiniSummaryApp from './pages/mini/MiniSummaryAppRoot.jsx'
import ServerDisplayApp from './pages/display/ServerDisplayAppRoot.jsx'
import ScannerApp from './pages/scanner/ScannerAppRoot.jsx'
import { SettingsProvider } from './core/settings/index.js'
import UiScale from './core/settings/UiScale.jsx'
import DeterrenceChaos from './features/activities/DeterrenceChaos.jsx'
import AnalyticsReporter from './core/analytics/AnalyticsReporter.jsx'
import PtzAppRoot from './pages/ptz/PtzAppRoot.jsx'
import MicApp from './pages/mic/MicApp.jsx'
import OperatingModeRouteSync from './features/session/OperatingModeRouteSync.jsx'
import PageExitGuard from './features/session/PageExitGuard.jsx'
import InitialSessionOverlay from './features/session/InitialSessionOverlay/index.jsx'
import ConfirmProvider from './ui/Popup/ConfirmProvider.jsx'
import AppErrorBoundary from './ui/AppErrorBoundary.jsx'

// Reporting and administration carry substantial route-specific libraries.
// Loading each only on its own route keeps charting and JSON Schema tooling out
// of ordinary rover-control sessions without changing either application's
// internal ownership.
const NetworkPage = lazy(() => import('./pages/network/NetworkPage.jsx'))
const AdminApp = lazy(() => import('./pages/admin/AdminApp.jsx'))
const SetupApp = lazy(() => import('./pages/admin/SetupApp.jsx'))

function lazyRoute(element, label) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-neutral-950 p-1 text-sm text-slate-300">Loading {label}…</div>}>
      {element}
    </Suspense>
  )
}

// A data router provides one blocker for links, programmatic navigation, and history.
const router = createBrowserRouter([{
  path: '*',
  element: (
    <>
      <AnalyticsReporter />
      <OperatingModeRouteSync />
      <PageExitGuard />
      <Routes>
        <Route path="/" element={<DriverPageRoot />} />
        <Route path="/spectate" element={<SpectatorApp />} />
        <Route path="/network" element={lazyRoute(<NetworkPage />, 'network health')} />
        <Route path="/mini" element={<MiniSummaryApp />} />
        <Route path="/display" element={<ServerDisplayApp />} />
        <Route path="/mic" element={<MicApp />} />
        <Route path="/scanner" element={<ScannerApp />} />
        <Route path="/setup" element={lazyRoute(<SetupApp />, 'setup')} />
        <Route path="/admin" element={lazyRoute(<AdminApp />, 'administration')} />
        {/*
          PTZ is a separate route so the driver layout and its replay
          panel are not mounted behind the camera controller. This
          also makes orientation changes a PTZ layout concern instead
          of a local overlay-open state owned by the driver page.
        */}
        <Route path="/ptz" element={<PtzAppRoot />} />
      </Routes>
    </>
  ),
}])

createRoot(document.getElementById('root')).render(
  <AppErrorBoundary>
  <StrictMode>
    <SocketProvider>
      <SessionProvider>
        {/* Every route depends on the first authoritative session snapshot.
            Mounting this opaque layer at the shared provider boundary prevents
            incomplete route-specific placeholders from flashing while still
            allowing every application tree to initialize underneath it. */}
        <InitialSessionOverlay />
        <TelemetryProvider>
          <SettingsProvider>
            <UiScale />
            <ChatProvider>
              <DeterrenceChaos />
              <ConfirmProvider>
                <RouterProvider router={router} />
              </ConfirmProvider>
            </ChatProvider>
          </SettingsProvider>
        </TelemetryProvider>
      </SessionProvider>
    </SocketProvider>
  </StrictMode>
  </AppErrorBoundary>,
)
