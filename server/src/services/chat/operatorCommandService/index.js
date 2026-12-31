// Operator Command Service
// Purpose: Routes transport-neutral operator command requests to registered server handlers.
// Scope: Owns shared parsing, authorization, feature gating, help, and execution without importing Discord.js.
const { formatHelp } = require('./help');
const { createLockCommand } = require('./commands/lock');
const { createModeCommand } = require('./commands/mode');
const { createSavedNoticeCommand } = require('./commands/savedNotice');
const { createPermissionsCommand } = require('./commands/permissions');
const { createHaCommand } = require('./commands/ha');
const { createLightsCommand } = require('./commands/lights');
const { createGreenCommand } = require('./commands/green');
const { createKickCommand } = require('./commands/kick');
const { createLiftCommand } = require('./commands/lift');
const { createNeatoCommand } = require('./commands/neato');
const { getCommandConfig } = require('./config');
const { buildCommandRegistry } = require('./registry');

/*
  Commands that enforce their own permissions inside their handler rather than at
  the dispatcher. `goal` and `reason` are readable by anyone but only writable by
  an admin. Listing them here keeps the general non-admin gate, which is driven
  by registry metadata, from rejecting them first.
*/
const SELF_GATED_ACTIONS = new Set(['', 'status', 'help', 'replay', 'bridge', 'goal', 'reason']);

/*
  Actions in this set can change operational safety or access policy, so
  lockdown mode narrows them from normal admins to lockdown admins. Lights
  is included because its lock/unlock subcommands change room policy. Its
  ordinary on/off/color actions are also intentionally restricted to a
  lockdown admin while the entire server is in lockdown.
*/
const MODERATION_ACTIONS = new Set(['lock', 'unlock', 'mode', 'goal', 'reason', 'permissions', 'lights', 'ha', 'green', 'kick', 'lift', 'neato']);

// The grantable permission a non-admin needs for each feature command.
const FEATURE_PERMISSIONS = new Map([
  ['lights', 'activities.control'],
  ['neato', 'neato.operate'],
  ['lift', 'lift.operate'],
]);

const NO_MENTIONS = { parse: [], repliedUser: false };

function createCommandHandlers(deps) {
  const {
    getMode,
    MODES,
  } = deps;
  // The prefix belongs to the always-available command system so every
  // transport parses the same namespace instead of maintaining local defaults.
  const { prefix: commandPrefix, timeStatusCommand } = getCommandConfig(deps.config);
  // The legacy time command is a bare word rather than a prefixed command. It
  // therefore needs its own configurable value, and `null` intentionally
  // disables it so multiple bots do not all answer `ts` in the same channel.
  // Lowercase cached copies avoid re-normalizing every message and keep command
  // matching case-insensitive without changing the original configured text
  // that is shown in help output.
  const normalizedCommandPrefix = commandPrefix.toLowerCase();
  const normalizedTimeStatusCommand = timeStatusCommand.toLowerCase();
  const registry = buildCommandRegistry(commandPrefix, timeStatusCommand);

  // Status, time status, replay delivery, and transport extensions may have
  // different presentation needs. Adapters inject those focused handlers while
  // the core retains parsing, policy, and command discovery ownership.
  const transportHandlers = deps.transportHandlers || {};
  const replayCommand = deps.createReplayTextCommand
    ? deps.createReplayTextCommand(deps)
    : transportHandlers.replay;
  const lockCommand = createLockCommand(deps);

  function replyWithHelp(request, options = {}) {
    return request.reply(formatHelp({
      commandPrefix,
      timeStatusCommand,
      includeDiscord: request.transport === 'discord',
      isFeatureEnabled: deps.isFeatureEnabled,
      ...options,
    }));
  }
  const handleUnknownCommand = (request) => replyWithHelp(request);

  // Most commands take the split words; a few take the rest of the line as typed.
  const withTokens = (command) => (request, { tokens }) => command?.(request, tokens);
  const withText = (command) => (request, { rest }) => command?.(request, rest);

  const handlers = new Map([
    ['', withText(transportHandlers.status)],
    ['status', withText(transportHandlers.status)],
    ['help', (request, { rest }) => replyWithHelp(request, { topic: rest })],
    ['replay', withText(replayCommand)],
    ['bridge', transportHandlers.bridge
      ? withTokens(transportHandlers.bridge)
      : (request) => replyWithHelp(request, { includeDiscord: false })],
    // HA activities have their own namespace; lights remains room-only.
    ['ha', withTokens(createHaCommand(deps))],
    ['lights', withTokens(createLightsCommand(deps))],
    ['green', withTokens(createGreenCommand(deps))],
    ['kick', withText(createKickCommand(deps))],
    ['lift', withTokens(createLiftCommand(deps))],
    ['neato', withTokens(createNeatoCommand(deps))],
    ['lock', (request, { rest }) => lockCommand(request, rest, true)],
    ['unlock', (request, { rest }) => lockCommand(request, rest, false)],
    ['mode', withTokens(createModeCommand(deps))],
    ['goal', withTokens(createSavedNoticeCommand({
      label: 'Global objective',
      noun: 'goal',
      get: deps.getGlobalObjective,
      set: deps.setGlobalObjective,
      clear: deps.clearGlobalObjective,
      sanitizeMentions: deps.sanitizeMentions,
    }))],
    ['reason', withTokens(createSavedNoticeCommand({
      label: 'Admin mode reason',
      noun: 'reason',
      get: deps.getAdminReason,
      set: deps.setAdminReason,
      clear: deps.clearAdminReason,
      sanitizeMentions: deps.sanitizeMentions,
    }))],
    ['permissions', withTokens(createPermissionsCommand(deps))],
  ]);

  function stripCommandPrefix(content) {
    const trimmed = String(content || '').trim();
    const lower = trimmed.toLowerCase();
    if (!lower.startsWith(normalizedCommandPrefix)) return null;

    const nextCharacter = trimmed.charAt(commandPrefix.length);
    // Prefixes are matched as whole command tokens so an instance using `rs`
    // still ignores ordinary words such as `rsvp`. This mirrors the old regex
    // behavior while letting each Discord bot instance use its own prefix.
    if (nextCharacter && !/\s/.test(nextCharacter)) return null;

    return trimmed.slice(commandPrefix.length).trim();
  }

  async function handleCommand(request) {
    if (request.actor?.bot) return;
    const content = (request.content || '').trim();
    const lower = content.toLowerCase();
    // Commands are intentionally matched as whole prefixes. The previous
    // startsWith checks made ordinary messages such as "rsvp" or "tshirt" look
    // like commands, which is especially bad now that web chat will run the
    // same server-side dispatcher before broadcasting user text.
    if (normalizedTimeStatusCommand && lower === normalizedTimeStatusCommand) return transportHandlers.timeStatus?.(request);

    const commandBody = stripCommandPrefix(content);
    if (commandBody === null) return;

    const tokens = commandBody ? commandBody.split(/\s+/) : [];
    const action = (tokens.shift() || '').toLowerCase();
    const rest = tokens.join(' ').trim();
    const isAdmin = Boolean(request.actor?.isAdmin);
    const isLockdownAdmin = Boolean(request.actor?.isLockdownAdmin);
    const mode = getMode();
    const commandDefinition = registry[action];
    if (commandDefinition?.requiredFeature && !deps.isFeatureEnabled(commandDefinition.requiredFeature)) {
      await request.reply({ content: `${commandDefinition.unavailableLabel || commandDefinition.requiredFeature} feature is disabled.` });
      return;
    }
    const isAccessModeCommand = commandDefinition?.permission === 'access-mode';

    // Feature commands are public activities while access is open or managed
    // by turns. In admin mode they follow the same admin-only boundary as rover
    // access, and lockdown continues to require the stricter lockdown role.
    // Keeping this policy in the shared dispatcher makes web chat and Discord
    // behave identically instead of each transport interpreting modes itself.
    const featureKey = FEATURE_PERMISSIONS.get(action);
    if (featureKey && !isAdmin && !require('../../access/identityService').hasUserPermission(request.actor?.userId, featureKey)) {
      return request.reply({ content: 'Permission required.', allowedMentions: NO_MENTIONS });
    }
    if (isAccessModeCommand && mode === MODES.ADMIN && !isAdmin) {
      await request.reply({ content: 'Admin mode: only admins can run feature commands.', allowedMentions: NO_MENTIONS });
      return;
    }

    if (!isAccessModeCommand && !isAdmin && !SELF_GATED_ACTIONS.has(action)) {
      await request.reply({ content: 'Only admins can run that command.', allowedMentions: NO_MENTIONS });
      return;
    }

    if (mode === MODES.LOCKDOWN && MODERATION_ACTIONS.has(action) && !isLockdownAdmin) {
      await request.reply({ content: 'Lockdown mode: only lockdown admins can run that command.', allowedMentions: NO_MENTIONS });
      return;
    }

    return (handlers.get(action) || handleUnknownCommand)(request, { tokens, rest });
  }

  return { handleCommand };
}

module.exports = { createCommandHandlers };
