// Operator Command Registry
// Purpose: Describes command categories, discovery text, permissions, and feature requirements in one place.
// Scope: Supplies transport-neutral metadata; execution handlers remain focused on server operations.
const CATEGORIES = {
  system: { title: 'System', names: ['help', 'status', 'replay', 'time-status'] },
  admin: { title: 'Admin', names: ['lock', 'unlock', 'mode', 'reason', 'goal', 'green', 'kick', 'permissions'] },
  features: { title: 'Features', names: ['lights', 'ha', 'lift', 'neato'] },
  discord: { title: 'Discord', names: ['bridge'] },
};

function buildCommandRegistry(prefix, timeCommand) {
  return {
    help: { category: 'system', summary: 'Show command help.', usage: [`${prefix} help [command|category]`] },
    status: { category: 'system', summary: 'Show rover status; rover names can be fuzzy.', usage: [`${prefix} status [rover]`] },
    replay: { category: 'system', summary: 'Create an instant replay from selected sources.', usage: [`${prefix} replay [sources]`] },
    'time-status': { category: 'system', summary: 'Show the current time status.', usage: timeCommand ? [timeCommand] : [] },
    lock: { category: 'admin', summary: 'Lock a rover.', usage: [`${prefix} lock <rover>`], access: 'Admin', permission: 'admin' },
    unlock: { category: 'admin', summary: 'Unlock a rover.', usage: [`${prefix} unlock <rover>`], access: 'Admin', permission: 'admin' },
    mode: { category: 'admin', summary: 'Change the server mode.', usage: [`${prefix} mode <open|restricted|turns|admin|lockdown>`], access: 'Admin', permission: 'admin' },
    reason: { category: 'admin', summary: 'Show, set, or clear the admin-mode reason.', usage: [`${prefix} reason [text|clear]`], access: 'Admin to change' },
    goal: { category: 'admin', summary: 'Show, set, or clear the global objective.', usage: [`${prefix} goal [text|clear]`], access: 'Admin to change' },
    // Green mode is fundamentally a server theme. Home Assistant lighting is
    // an optional enhancement, so the command must remain available when that
    // integration is absent.
    green: { category: 'admin', summary: 'Toggle green room and page mode.', usage: [`${prefix} green <on|off>`], access: 'Admin', permission: 'admin' },
    // Locks are moderation only; entity actions remain in the Activities card.
    ha: { category: 'features', summary: 'List activity control locks or lock/unlock an item by name or entity ID.', usage: [`${prefix} ha status`, `${prefix} ha <lock|unlock> <name or entity ID>`], access: 'Admin', permission: 'admin', requiredFeature: 'homeAssistantActivities', unavailableLabel: 'Activity Controls' },
    lights: {
      category: 'features',
      summary: 'Control room lights or manage the admin light lock.',
      usage: [
        `${prefix} lights <on|off|colors|disco>`,
        `${prefix} lights <status|lock|unlock>`,
      ],
      access: 'Light controls are public unless server access is restricted; lock controls require admin',
      permission: 'access-mode',
      requiredFeature: 'homeAssistant',
      unavailableLabel: 'Home Assistant',
    },
    kick: { category: 'admin', summary: 'Remove a user from their current rover.', usage: [`${prefix} kick <user> [reason]`], access: 'Admin', permission: 'admin' },
    permissions: {
      category: 'admin',
      summary: 'Manage registered user permissions.',
      usage: [
        `${prefix} permissions list [permission]`,
        `${prefix} permissions inspect <user>`,
        `${prefix} permissions reset <permission> for <user>`,
        `${prefix} permissions grant <permission> for <user>`,
        `${prefix} permissions revoke <permission> for <user>`,
      ],
      access: 'Admin',
      permission: 'admin',
    },
    lift: { category: 'features', summary: 'Show or move the lift.', usage: [`${prefix} lift <status|up|down>`], access: 'Public unless server access is restricted', permission: 'access-mode', requiredFeature: 'lift', unavailableLabel: 'Lift' },
    neato: {
      category: 'features',
      summary: 'Show or control Neato.',
      usage: [
        `${prefix} neato <status|start|home|sound|clear>`,
        `${prefix} neato navigation <normal|gentle|deep|quick>`,
      ],
      access: 'Public unless server access is restricted',
      permission: 'access-mode',
      requiredFeature: 'neato',
      unavailableLabel: 'Neato',
    },
    bridge: { category: 'discord', summary: 'Configure this Discord server chat bridge.', usage: [`${prefix} bridge`, `${prefix} bridge here <global|private>`, `${prefix} bridge mode <global|private>`, `${prefix} bridge off`], access: 'Discord server manager' },
  };
}

module.exports = { CATEGORIES, buildCommandRegistry };
