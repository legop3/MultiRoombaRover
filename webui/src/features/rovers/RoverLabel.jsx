import { useMemo } from 'react';
import { useSessionSelector } from '../../core/session/SessionContext.jsx';
import { roverNameChromeStyle, roverTextColor } from './roverColor.js';
import { classNames } from '../../lib/classNames.js';

function resolveText({ rover, name, fallback, roverId, rosterEntry }) {
  const candidates = [
    name,
    rover?.name,
    rosterEntry?.name,
    fallback,
    roverId,
    rover?.id,
    rosterEntry?.id,
    'No rover',
  ];
  for (const candidate of candidates) {
    const text = String(candidate || '').trim();
    if (text) return text;
  }
  return 'No rover';
}

export default function RoverLabel({
  rover = null,
  roverId = null,
  name = null,
  colors = null,
  fallback = null,
  className = '',
  as: Component = 'span',
  ...props
}) {
  const resolvedRoverId = roverId ?? rover?.id ?? null;
  const rosterEntry = useSessionSelector((state) => {
    if (!resolvedRoverId) return null;
    const roster = Array.isArray(state.session?.roster) ? state.session.roster : [];
    return roster.find((entry) => String(entry?.id) === String(resolvedRoverId)) || null;
  });
  const resolvedColors = colors ?? rover?.colors ?? rosterEntry?.colors ?? null;
  const label = useMemo(
    () => resolveText({ rover, name, fallback, roverId: resolvedRoverId, rosterEntry }),
    [fallback, name, resolvedRoverId, rosterEntry, rover],
  );

  return (
    <Component
      className={classNames(
        'inline-block rounded-sm border border-transparent px-1 py-px font-semibold',
        className,
      )}
      style={{ ...roverNameChromeStyle(resolvedColors, 0.5), color: roverTextColor(resolvedColors) }}
      {...props}
    >
      {label}
    </Component>
  );
}
