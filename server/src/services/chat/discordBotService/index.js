// Discord Bot Service
// Purpose: Composes Discord client bootstrap, command routing, presence rotation, and integration/event wiring.
// Scope: Keeps the service entrypoint focused on orchestration while delegating behavior to focused modules.
const {
  Client,
  GatewayIntentBits,
  Partials,
} = require('discord.js');
const logger = require('../../../globals/logger').child('discordBot');
const io = require('../../../globals/io');
const { sanitizeMentions } = require('../../../helpers/text');
const {
  loadConfig,
  isFeatureEnabled,
  registerConfigurationHandler,
} = require('../../../configuration');
const roverManager = require('../../rovers/roverManager');
const { getRoster, lockRover, rovers } = roverManager;
const { MODES, getMode, setMode } = require('../../access/modeManager');
const { sendExternalMessage, sendExternalTyping } = require('../chatService');
const { buildReplayVideo, getReplaySources, getDefaultDiscordSources, validateSources, tryTriggerReplay } = require('../../media/replayEngineV2');
const { getActiveDrivers, turnEvents } = require('../../rovers/turnService');
const { getNickname, nicknameEvents } = require('../../access/nicknameService');
const { getGlobalObjective, setGlobalObjective, clearGlobalObjective } = require('../../notices/globalObjectiveService');
const { getAdminReason, setAdminReason, clearAdminReason } = require('../../notices/adminReasonService');
const homeAssistantService = require('../../home/homeAssistantService');
// Both command transports use the same activity lock owner.
const homeAssistantActivitiesService = require('../../home/homeAssistantActivitiesService');
const liftService = require('../../home/liftService');
const neatoService = require('../../home/neatoService');
const {
  getGuildConfig,
  listGuildConfigs,
  removeGuildConfig,
  setGuildConfig,
  normalizeMode,
  VALID_MODES,
} = require('../discordGuildStore');
const {
  listUsersForAdmin,
  listUsersWithPermission,
  listRegisteredPermissions,
  setUserPermission,
} = require('../../access/identityService');
const {
  attachDmMessage: attachPrivateAccessDmMessage,
  getRequestByMessageId: getPrivateAccessRequestByMessageId,
  approveRequest: approvePrivateAccessRequest,
  denyRequest: denyPrivateAccessRequest,
} = require('../../access/privateRoverAccessRequestService');
const { subscribe } = require('../../core/eventBus');
const { createPresenceManager } = require('./presence');
const { createConnectionManager } = require('./connection');
const { createChannelIO } = require('./channelIO');
const { createCommandHandlers } = require('../operatorCommandService');
const greenModeService = require('../../home/greenModeService');
const { createDiscordTransportHandlers, createDiscordCommandRequest } = require('./commandAdapter');
const { createIntegrations } = require('./integrations');
const { createLiveStatus } = require('./liveStatus');
const { isAdminUser, isLockdownAdminUser, getLockdownAdminIds } = require('./administrators');
const { createReplayDeliveryProvider } = require('./replayDelivery');
const { createBridgeMirror } = require('./bridgeMirror');
const { registerPreferredDeliveryProvider } = require('../../media/replayDeliveryService');

// Keep configuration object identities stable for the active runtime's helpers.
const config = structuredClone(loadConfig());
const discordConfig = config.discord || {};

if (!discordConfig.enabled) logger.info('Discord disabled by config');

const intents = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.GuildMessageTyping,
  GatewayIntentBits.DirectMessages,
  GatewayIntentBits.DirectMessageReactions,
  GatewayIntentBits.MessageContent,
];

function countReady() {
  const roster = getRoster().filter((entry) => roverManager.canReplayRoverId(entry.id));
  const total = roster.length;
  const ready = roster.filter((r) => !r.locked).length;
  return { ready, total };
}

// Each connection owns its listeners, timers, and cached Discord objects.
// Rebuilding them prevents a reconnect from retaining a destroyed client.
function createDiscordRuntime() {
  const client = new Client({
    intents,
    partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User],
  });
  const channelIO = createChannelIO({
    client,
    logger,
    sanitizeMentions,
  });

  const presence = createPresenceManager({
    client,
    logger,
    getMode,
    getGlobalObjective,
    countReady,
  });

  // Discord is the preferred replay host only while this optional feature is
  // active. The core replay delivery service owns generation and automatically
  // falls back to its local media store when any operation below fails.
  const unregisterReplayProvider = registerPreferredDeliveryProvider(
    createReplayDeliveryProvider({ logger, channelIO, config, discordConfig }),
  );

  const commandDependencies = {
    logger,
    client,
    io,
    rovers,
    roverManager,
    getMode,
    MODES,
    setMode,
    lockRover,
    getNickname,
    getActiveDrivers,
    buildReplayVideo,
    getReplaySources,
    getDefaultDiscordSources,
    validateSources,
    tryTriggerReplay,
    getGlobalObjective,
    setGlobalObjective,
    clearGlobalObjective,
    getAdminReason,
    setAdminReason,
    clearAdminReason,
    // Room-light lock commands must use the same Home Assistant service instance
    // as sockets, HA button triggers, and idle/darkness policies. Passing the
    // service into the shared command router keeps Discord and mirrored web-chat
    // command behavior aligned without duplicating Home Assistant calls here.
    homeAssistantService,
    homeAssistantActivitiesService,
    greenModeService,
    liftService,
    neatoService,
    isFeatureEnabled,
    getGuildConfig,
    setGuildConfig,
    removeGuildConfig,
    normalizeMode,
    VALID_MODES,
    listUsersForAdmin,
    listUsersWithPermission,
    listRegisteredPermissions,
    setUserPermission,
    sanitizeMentions,
    sendToChannel: channelIO.sendToChannel,
    isAdminUser,
    isLockdownAdminUser,
    discordConfig,
    config,
  };
  commandDependencies.transportHandlers = createDiscordTransportHandlers(commandDependencies);
  const commands = createCommandHandlers(commandDependencies);

  const integrations = createIntegrations({
    logger,
    client,
    config,
    discordConfig,
    rovers,
    roverManager,
    getMode,
    MODES,
    getGlobalObjective,
    getActiveDrivers,
    getNickname,
    subscribe,
    sendExternalMessage,
    sendExternalTyping,
    getGuildConfig,
    listGuildConfigs,
    attachPrivateAccessDmMessage,
    getPrivateAccessRequestByMessageId,
    approvePrivateAccessRequest,
    denyPrivateAccessRequest,
    getLockdownAdminIds,
    isAdminUser,
    isLockdownAdminUser,
    sendToChannel: channelIO.sendToChannel,
    fetchChannel: channelIO.fetchChannel,
    clearTypingMessage: channelIO.clearTypingMessage,
    sendTypingMessage: channelIO.sendTypingMessage,
    schedulePresenceRotation: presence.schedulePresenceRotation,
    buildReplayVideo,
    sanitizeMentions,
  });

  const integrationHandlers = integrations.register();
  const liveStatus = createLiveStatus({
    client, logger, discordConfig, roverManager, getActiveDrivers, getNickname,
    io, fetchChannel: channelIO.fetchChannel, sanitizeMentions,
    turnEvents, nicknameEvents,
  });

  const { createBridgeMirroredCommandMessage } = createBridgeMirror({ client, config });

  client.on('messageCreate', async (message) => {
    try {
      if (message.channelId === discordConfig.channels?.liveStatus?.trim()) {
        liveStatus.update(true);
        return;
      }
      await integrationHandlers.handleBridgeInbound(message);
      const commandMessage = createBridgeMirroredCommandMessage(message);
      await commands.handleCommand(createDiscordCommandRequest(commandMessage, { isAdminUser, isLockdownAdminUser }));
    } catch (err) {
      logger.warn('Error handling Discord message', err.message);
    }
  });

  client.on('clientReady', () => {
    logger.info('Discord bot logged in', { tag: client.user?.tag });
    presence.schedulePresenceRotation();
    // Discord is only a delivery consumer. Starting its scheduler after the bot
    // is ready avoids failed sends during login while the collector continues to
    // operate independently of Discord availability.
    liveStatus.start();
  });

  return {
    client,
    refresh() {
      if (client.isReady()) liveStatus.start();
    },
    stop() {
      for (const event of ['clientReady', 'messageCreate', 'typingStart', 'messageReactionAdd']) {
        client.removeAllListeners(event);
      }
      integrationHandlers.stop();
      unregisterReplayProvider();
      presence.stop();
      liveStatus.stop();
      channelIO.stop();
    },
  };
}

const connection = createConnectionManager({ createRuntime: createDiscordRuntime, logger });

function replaceObject(target, source = {}) {
  Object.keys(target).forEach((key) => delete target[key]);
  Object.assign(target, structuredClone(source));
}

async function applyDiscordConfig(nextDiscordConfig = {}) {
  replaceObject(discordConfig, nextDiscordConfig);
  config.discord = discordConfig;
  await connection.configure(discordConfig);
  connection.refresh();
}

function applySharedConfigSection(section, value) {
  config[section] = structuredClone(value);
}

registerConfigurationHandler('discord', applyDiscordConfig);
['commands', 'publicUrl', 'timezone'].forEach((section) => {
  registerConfigurationHandler(section, (value) => applySharedConfigSection(section, value));
});

connection.configure(discordConfig).catch((err) => {
  logger.error('Discord startup failed', err.message);
});
