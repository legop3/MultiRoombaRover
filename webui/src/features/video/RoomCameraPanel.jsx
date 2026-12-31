// Room Camera Panel
// Purpose: Defines the Room Camera Panel module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useMemo, useState } from 'react';
import { useSessionSelector } from '../../core/session/SessionContext.jsx';
import { useSettingsNamespace } from '../../core/settings/index.js';
import { usePtzCameraSnapshots, useRoomCameraSnapshots } from './useSnapshotFeeds.js';
import useVisibilityGate from './useVisibilityGate.js';
import { PTZ_CAMERA_ID } from '../../lib/ptzCamera.js';
import RoomCameraFeed from './RoomCameraFeed.jsx';
import CardFrame from '../../ui/CardFrame.jsx';
import { isFeatureEnabled } from '../../lib/features.js';

function EmptyState() {
  return (
    <CardFrame title="Room Cameras" bodyClassName="space-y-0.5 text-sm">
      <p className="text-center text-slate-400">No room cameras configured.</p>
      <p className="text-center text-slate-500">Add entries to server config to populate this list.</p>
    </CardFrame>
  );
}

const ORIENTATIONS = ['horizontal', 'vertical'];

function normalizeOrientation(value, fallback) {
  if (ORIENTATIONS.includes(value)) {
    return value;
  }
  return fallback;
}

export default function RoomCameraPanel(props) {
  const enabled = useSessionSelector((state) =>
    isFeatureEnabled(state, 'roomCameras') || isFeatureEnabled(state, 'ptzCamera'),
  );

  /*
    Camera-panel visibility belongs with the panel. PTZ is included here because
    the user-facing request is "show it as a room camera"; the rendering path
    still uses the same RoomCameraFeed tile as ordinary room cameras.
  */
  if (!enabled) return null;

  return <RoomCameraPanelContent {...props} />;
}

function RoomCameraPanelContent({
  defaultOrientation = 'horizontal',
  orientation: forcedOrientation,
  hideLayoutToggle = false,
  hideHeader = false,
  panelId = null,
}) {
  const roomCamerasEnabled = useSessionSelector((state) => isFeatureEnabled(state, 'roomCameras'));
  const ptzEnabled = useSessionSelector((state) => isFeatureEnabled(state, 'ptzCamera'));
  const ptz = useSessionSelector((state) => state.session?.ptzCamera || null);
  const cameras = useSessionSelector((state) => state.session?.roomCameras || []);
  const cameraSources = useMemo(() => {
    const base = roomCamerasEnabled ? cameras : [];
    if (!ptzEnabled || !ptz) return base;
    /*
      PTZ snapshots use a different socket namespace from room cameras, but the
      display model is intentionally the same: an id, a label, and a feed object.
      Marking the type lets the subscription layer stay separate while the tile
      renderer remains shared.
    */
    return [
      ...base,
      {
        id: PTZ_CAMERA_ID,
        name: ptz.name || 'PTZ Camera',
        type: 'ptz',
      },
    ];
  }, [cameras, ptz, ptzEnabled, roomCamerasEnabled]);
  const cameraIds = useMemo(
    () => cameraSources.filter((camera) => camera.type !== 'ptz').map((camera) => camera.id),
    [cameraSources],
  );
  const { containerRef: panelRef, isVisible: isPanelVisible } = useVisibilityGate(true);
  const feedMap = useRoomCameraSnapshots(cameraIds, { enabled: isPanelVisible });
  const ptzFeeds = usePtzCameraSnapshots([PTZ_CAMERA_ID], { enabled: isPanelVisible && ptzEnabled });
  const { value: orientationSettings, save: saveOrientationSettings } = useSettingsNamespace('roomCameraPanels');
  const [orientation, setOrientation] = useState(() =>
    normalizeOrientation(
      panelId ? orientationSettings?.[panelId] : defaultOrientation,
      normalizeOrientation(defaultOrientation, 'horizontal'),
    ),
  );
  const storedOrientation = panelId ? orientationSettings?.[panelId] : null;
  const effectiveOrientation = forcedOrientation
    ? normalizeOrientation(forcedOrientation, 'horizontal')
    : normalizeOrientation(
        /*
          Settings are external state, so derive from them during render instead
          of mirroring them into local state from an effect. Local state remains
          useful as the immediate value after clicking the layout toggle, while
          stored settings win once the settings provider has loaded or saved.
        */
        storedOrientation || orientation,
        'horizontal',
      );
  const containerClass =
    effectiveOrientation === 'vertical' ? 'flex flex-col gap-0.5' : 'grid gap-0.5 md:grid-cols-2';
  const showLayoutToggle = !hideLayoutToggle && !forcedOrientation && cameraSources.length > 0;
  const applyOrientation = (next) => {
    setOrientation(next);
    if (panelId) {
      saveOrientationSettings((current) => ({ ...(current || {}), [panelId]: next }));
    }
  };

  if (cameraSources.length === 0) {
    return (
      <div ref={panelRef}>
        <EmptyState />
      </div>
    );
  }

  const actions = showLayoutToggle ? (
    <div className="flex items-center gap-0.5 text-[0.68rem] text-slate-400">
      <span>Layout</span>
      <div className="inline-flex overflow-hidden rounded-sm border border-slate-700">
        {ORIENTATIONS.map((option) => (
          <button
            key={option}
            type="button"
            className={`px-1 py-0.5 ${effectiveOrientation === option ? 'bg-slate-600 text-white' : 'bg-transparent text-slate-400 hover:text-white'}`}
            onClick={() => applyOrientation(option)}
          >
            {option === 'vertical' ? 'Vertical' : 'Grid'}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <div ref={panelRef}>
      <CardFrame
        title="Room cameras"
        actions={actions}
        hideHeader={hideHeader}
        bodyClassName="space-y-0.5 text-base"
      >
        <div className={containerClass}>
          {cameraSources.map((camera) => {
            const feed = camera.type === 'ptz' ? ptzFeeds[camera.id] || null : feedMap[camera.id] || null;
            return (
              <article key={camera.id} className="w-full space-y-0.5 p-0.5">
                {/* <header className="space-y-0.5">
                  <p className="text-lg font-semibold text-white">{camera.name || camera.id}</p>
                  {camera.description && <p className="text-xs text-slate-500">{camera.description}</p>}
                </header> */}
                <RoomCameraFeed feed={feed} label={camera.name || camera.id} />
              </article>
            );
          })}
        </div>
      </CardFrame>
    </div>
  );
}
