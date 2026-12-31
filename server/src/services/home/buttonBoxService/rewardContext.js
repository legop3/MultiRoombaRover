// Everything a button box reward is allowed to do to the server.
// Lasting effects are saved so a restart can undo or resume them.
function createRewardContext(deps) {
  const {
    logger,
    store,
    issueCommand,
    roverManager,
    sendAlert,
    publishEvent,
    sendExternalTyping,
    sendExternalMessage,
    sendSystemMessage,
    getMode,
    setMode,
    getAdminReason,
    setAdminReason,
    clearAdminReason,
    assignmentService,
    getHomeAssistantState,
    setHomeAssistantEntityState,
    setHomeAssistantLightsLockedOn,
    setGreenMode,
    isGreenModeEnabled,
    onGreenModeChange,
  } = deps;

  function saveEffect(effectId, payload = {}) {
    const state = store.getState();
    state.effects = state.effects && typeof state.effects === 'object' ? state.effects : {};
    state.effects[effectId] = payload;
    store.writeState();
  }

  function clearEffect(effectId) {
    const state = store.getState();
    if (state.effects && typeof state.effects === 'object' && state.effects[effectId]) {
      delete state.effects[effectId];
      store.writeState();
    }
  }

  function buildRewardContext() {
    return {
      logger,
      issueCommand,
      listOnlineRovers: () => roverManager.getRoster(),
      sendAlert,
      publishEvent,
      sendExternalTyping,
      sendExternalMessage,
      sendSystemMessage,
      getMode,
      setMode: (mode, source = 'buttonbox') =>
        setMode(
          mode,
          { data: { role: 'admin', user: { username: source } } },
          { force: true },
        ),
      getAdminReasonText: () => getAdminReason()?.text || null,
      setAdminReason: (text, source = 'buttonbox') => setAdminReason(text, { by: source }),
      clearAdminReason: (source = 'buttonbox') => clearAdminReason({ by: source }),
      rerollAssignments: () => assignmentService.rerollAssignments(),
      getHomeAssistantEntities: () => {
        const entities = getHomeAssistantState()?.entities;
        return Array.isArray(entities) ? entities : [];
      },
      getHomeAssistantLightPolicy: () => getHomeAssistantState()?.lightPolicy || null,
      setHomeAssistantEntityState: (entityId, state) =>
        setHomeAssistantEntityState(entityId, state, { source: 'buttonBoxReward' }),
      setHomeAssistantLightsLockedOn: (next, options = {}) =>
        setHomeAssistantLightsLockedOn(next, options),
      // Rewards receive the standalone feature boundary rather than reaching
      // into Home Assistant or duplicating green-mode state and alerts.
      setGreenMode: (next, options = {}) => setGreenMode(next, options),
      isGreenModeEnabled: () => isGreenModeEnabled(),
      onGreenModeChange: (listener) => onGreenModeChange(listener),
      saveEffect,
      clearEffect,
    };
  }

  return { buildRewardContext, clearEffect };
}

module.exports = { createRewardContext };
