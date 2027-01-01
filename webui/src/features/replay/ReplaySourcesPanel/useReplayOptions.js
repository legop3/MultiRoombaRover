// Replay Options Hook
// Purpose: Remembers this panel's replay title and sidebar choice, falling back to a title from the assigned rover.
import { useMemo } from 'react';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
import { useSettingsNamespace } from '../../../core/settings/index.js';

export default function useReplayOptions({ panelId, assignmentRoverId }) {
  const roster = useSessionSelector((state) => state.session?.roster ?? []);
  const { value: settings, save: saveSettings } = useSettingsNamespace('replaySources');
  // Settings keys include the panel id because the same replay source control is
  // mounted in desktop, portrait, and landscape layouts with independent saved UI
  // preferences.
  const includeSidebarKey = `${panelId}:includeSidebar`;
  const titleKey = `${panelId}:title`;

  const defaultTitle = useMemo(() => {
    const roverId = assignmentRoverId || null;
    const roverName =
      roverId && Array.isArray(roster)
        ? roster.find((entry) => String(entry?.id) === String(roverId))?.name || roverId
        : '';
    return roverName ? `Replay: ${roverName}` : 'Replay';
  }, [assignmentRoverId, roster]);

  const savedTitle = settings?.[titleKey];
  return {
    defaultTitle,
    title: typeof savedTitle === 'string' ? savedTitle : defaultTitle,
    setTitle: (title) => saveSettings((current) => ({ ...(current || {}), [titleKey]: title })),
    includeSidebar: settings?.[includeSidebarKey] !== false,
    setIncludeSidebar: (enabled) => saveSettings((current) => ({ ...(current || {}), [includeSidebarKey]: enabled })),
  };
}
