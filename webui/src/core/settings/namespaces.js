// Settings Namespaces
// Purpose: Holds the default value of every saved setting in one place.
import { DEFAULT_KEYMAP } from '../controls/constants.js';
import { DEFAULT_PAGE_THEME_KEY } from '../../ui/themes/catalog.js';

export const INPUT_SETTINGS_DEFAULTS = {
  keyboard: {
    baseSpeed: 210,
    turboSpeed: 500,
    precisionSpeed: 100,
    tiltSpeed: 90,
    tiltIntervalMs: 110,
  },
};

export const GAMEPAD_PROFILE_DEFAULT = {
  behaviorVersion: 4,
  label: 'Default',
  promptStyle: 'auto',
  calibration: {
    // Steering mode changes only how controller axes are interpreted. Both modes still emit the
    // same normalized drive vector consumed by the shared rover control pipeline.
    driveMode: 'single',
    driveDeadzone: 0.18,
    cameraDeadzone: 0.08,
    auxDeadzone: 0.05,
    driveCurve: 'linear',
    cameraCurve: 'linear',
    auxCurve: 'linear',
    cameraMode: 'velocity',
    cameraSensitivity: 60,
    auxSideScale: 0.55,
    baseSpeed: 500,
    turboSpeed: 500,
    precisionSpeed: 100,
  },
  bindings: {
    drive: {
      kind: 'axisPair',
      sources: [{ kind: 'axisPair', x: 0, y: 1, invertX: false, invertY: true }],
    },
    // Tank steering treats the two vertical stick axes as independent wheel throttles. These
    // remain separate bindings so controllers with unusual layouts can capture and invert each
    // track without affecting the conventional single-stick mapping above.
    tankLeft: {
      kind: 'axis',
      sources: [{ kind: 'axis', index: 1, invert: true }],
    },
    tankRight: {
      kind: 'axis',
      sources: [{ kind: 'axis', index: 3, invert: true }],
    },
    cameraTilt: {
      kind: 'axis',
      sources: [{ kind: 'axis', index: 3, invert: true }],
    },
    // Tank mode consumes both stick Y axes for driving, so its existing camera axis is exposed as
    // two independently remappable buttons. Runtime combines them into the same signed camera
    // value used by the analog single-stick binding; no camera-specific command path is added.
    tankCameraUp: {
      kind: 'button',
      sources: [{ kind: 'button', index: 12 }],
    },
    tankCameraDown: {
      kind: 'button',
      sources: [{ kind: 'button', index: 13 }],
    },
    mainBrush: {
      kind: 'axis',
      sources: [{ kind: 'buttonAxis', index: 6 }],
    },
    sideBrush: {
      kind: 'axis',
      sources: [{ kind: 'buttonAxis', index: 7 }],
    },
    vacuum: {
      kind: 'button',
      sources: [{ kind: 'button', index: 1 }],
    },
    allAux: {
      kind: 'button',
      sources: [{ kind: 'button', index: 0 }],
    },
    mainReverse: {
      kind: 'button',
      sources: [],
    },
    sideReverse: {
      kind: 'button',
      sources: [],
    },
    driveMacro: {
      kind: 'button',
      sources: [{ kind: 'button', index: 9 }],
    },
    dockMacro: {
      kind: 'button',
      sources: [{ kind: 'button', index: 3 }],
    },
    headlightToggle: {
      kind: 'button',
      sources: [{ kind: 'button', index: 4 }],
    },
    laserToggle: {
      kind: 'button',
      sources: [{ kind: 'button', index: 5 }],
    },
    boostModifier: {
      kind: 'button',
      // Full-stick driving already reaches the rover's 500-unit limit, so a default turbo button
      // would claim a useful physical control without changing output.
      sources: [],
    },
    slowModifier: {
      kind: 'button',
      sources: [{ kind: 'button', index: 10 }],
    },
    hornHonk: {
      kind: 'button',
      sources: [{ kind: 'button', index: 2 }],
    },
    micPtt: {
      kind: 'button',
      sources: [],
    },
    videoFilterCycle: {
      kind: 'button',
      sources: [],
    },
    chatFocus: {
      kind: 'button',
      sources: [],
    },
    songNoteUp: {
      kind: 'button',
      sources: [{ kind: 'button', index: 12 }],
    },
    songNoteDown: {
      kind: 'button',
      sources: [{ kind: 'button', index: 13 }],
    },
    homeAssistantOn: {
      kind: 'button',
      sources: [{ kind: 'button', index: 15 }],
    },
    homeAssistantOff: {
      kind: 'button',
      sources: [{ kind: 'button', index: 14 }],
    },
    /* These direct digital aux actions mirror the keyboard contract exactly. They start empty
       because the analog trigger/stick defaults above are friendlier on a controller, but users
       can bind either style without the shared control system knowing which device produced it. */
    auxMainForward: { kind: 'button', sources: [] },
    auxMainReverse: { kind: 'button', sources: [] },
    auxSideForward: { kind: 'button', sources: [] },
    auxSideReverse: { kind: 'button', sources: [] },
    auxVacuumFast: { kind: 'button', sources: [] },
    auxVacuumSlow: { kind: 'button', sources: [] },
    auxAllForward: { kind: 'button', sources: [] },
  },
};

export const GAMEPAD_SETTINGS_DEFAULTS = {
  // Runtime instance selection includes the browser slot so two identical controllers remain
  // distinguishable, while profiles below stay keyed by reusable hardware signature.
  activeInstanceKey: null,
  profiles: {},
  defaults: {
    profile: GAMEPAD_PROFILE_DEFAULT,
  },
};

export const HORN_SETTINGS_DEFAULTS = {
  waveform: 'saw',
  freqs: [440, 550, 660, 0],
};

export const AUDIO_SETTINGS_DEFAULTS = {
  masterVolume: 1,
  alertVolume: 0.5,
  roverVolume: 1,
  roomVolume: 1,
  mainBrushDuckEnabled: true,
  mainBrushDuckAmount: 0.75,
};

// Matches the slate-100 used for chat text that carries no color of its own.
export const DEFAULT_CHAT_TEXT_COLOR = '#f1f5f9';

export const VIDEO_SETTINGS_DEFAULTS = {
  // Keep the default as unfiltered color because most rovers still provide useful color
  // information. The filter is an operator preference, so it belongs in persisted UI
  // settings instead of being inferred from a rover stream or camera URL.
  colorFilter: 'none',
};

// useSettingsNamespace merges saved values over these, so callers never need to
// repeat a default. Namespaces that only store dynamic keys (card sizes, pod
// visibility, camera orientation, replay sources) have no entry.
export const SETTINGS_DEFAULTS = {
  audio: AUDIO_SETTINGS_DEFAULTS,
  chat: { messageHistory: [] },
  controls: { keymap: DEFAULT_KEYMAP },
  displayPage: { showReplayPopups: true },
  gamepad: GAMEPAD_SETTINGS_DEFAULTS,
  help: { showOnLoad: true },
  horn: HORN_SETTINGS_DEFAULTS,
  identity: { cookieUserId: '' },
  inputs: INPUT_SETTINGS_DEFAULTS,
  miniPage: { rotateCameras: true, showReplayPopups: true },
  networkPage: { minutes: 30 },
  overseerPreference: { enabled: false },
  page: {
    backgroundTheme: DEFAULT_PAGE_THEME_KEY,
    connectionTransport: 'websocket',
    fullscreenPromptShown: false,
    interInstanceTransferSettings: true,
    swapMobileControlColumns: false,
    uiScale: 100,
    undockSpeed: null,
  },
  profile: { nickname: '', profileImageUrl: '' },
  quickstart: { showOnLoad: true },
  roverMic: { openMicEnabled: false },
  spectatorPage: {
    showPtz: true,
    showReplayPopups: true,
    showRoomCameras: true,
    showRovers: true,
    showSidebar: true,
  },
  tts: { engine: 'piper' },
  video: VIDEO_SETTINGS_DEFAULTS,
};
