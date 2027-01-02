const backupRestoreService = require('./src/services/admin/backupRestoreService');

// A staged restore must replace data before configuration, identity, or report
// services open SQLite. Requiring the service here is safe because its runtime
// HTTP/socket dependencies remain lazy until register() is called below.
backupRestoreService.applyPendingRestore();

require('./src/globals/logger');
require('./src/globals/config');
require('./src/globals/http');
require('./src/globals/io');
require('./src/globals/ws');

require('./src/helpers/sensorDecoder');

require('./src/services/notices/alertService');
require('./src/services/access/authService');
// Setup remains available only until the first lockdown administrator exists;
// the administrative configuration gateway then owns all subsequent changes.
require('./src/services/admin/setupService');
require('./src/services/admin/adminConfigurationService');
require('./src/services/core/eventBus');
require('./src/services/access/modeManager');
require('./src/services/access/lockdownGuard');
require('./src/services/rovers/roverManager');
// Help monitoring subscribes to roverManager telemetry before assignment and
// session services begin consuming the resulting roster state.
require('./src/services/rovers/roverHelpService');
require('./src/services/rovers/commandService');
require('./src/services/rovers/roverConnectionService');
require('./src/services/rovers/roverManagementService');
require('./src/services/rovers/assignmentService');
require('./src/services/rovers/roverRebootService');
require('./src/services/access/nicknameService');
require('./src/services/access/verificationService');
require('./src/services/access/identityAdminService');
require('./src/services/access/privateRoverAccessRequestService');
require('./src/services/chat/chatService');
require('./src/services/chat/overseerControlService');
require('./src/services/notices/globalObjectiveService');
require('./src/services/admin/serverControlService');
require('./src/services/media/videoSessions');
require('./src/services/media/ptzCameraService');
require('./src/services/media/videoAuthService');
require('./src/services/media/mediaMtxService');
require('./src/services/media/videoSocketService');
require('./src/services/media/roomCameraService');
require('./src/services/rovers/roverSnapshotService');
require('./src/services/notices/interInstanceService');
require('./src/services/home/humanAlertButtonService');
require('./src/services/core/embedHttpService');
require('./src/services/admin/logStreamService');
require('./src/services/admin/adminLogService');
require('./src/services/admin/networkHealth');
require('./src/services/home/homeAssistantService');
require('./src/services/home/idleService');
require('./src/services/home/neatoService');
require('./src/services/home/liftService');
require('./src/services/rovers/roverSpeakerService/admin');
require('./src/services/rovers/roverSpeakerService/sources/mic');
require('./src/services/rovers/roverSpeakerService/sources/files');
require('./src/services/rovers/roverSpeakerService/sources/sstv');
require('./src/services/home/buttonBoxService');
require('./src/services/home/barcodeScannerService');
require('./src/services/home/balanceBoardService');
require('./src/services/core/sessionService');
require('./src/services/rovers/batteryManager');
require('./src/services/rovers/roverLearningService');
require('./src/services/media/replayEngineV2');
// Replay delivery is a core service. It must subscribe before the optional
// Discord feature so web requests always have a local delivery path.
require('./src/services/media/replayDeliveryService');
require('./src/services/chat/discordBotService');
backupRestoreService.register();
require('./src/services/core/httpServer');
