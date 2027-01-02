// Replay Selection Hook
// Purpose: Tracks which cameras are ticked, starting from the user's own camera and dropping ones that go away.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
import { shallowArrayEqual } from '../../../lib/shallowEqual.js';

function normalizeSources(list = []) {
  return list
    .map((entry) => {
      if (!entry?.type || !entry?.id) return null;
      return {
        type: entry.type,
        id: String(entry.id),
        label: entry.label || String(entry.id),
        colors: entry.colors || null,
        key: `${entry.type}:${entry.id}`,
      };
    })
    .filter(Boolean);
}

export default function useReplaySelection({ assignmentRoverId, defaultSelectedKey }) {
  const replaySources = useSessionSelector((state) => state.session?.replaySources ?? []);
  const sources = useMemo(() => normalizeSources(replaySources || []), [replaySources]);
  const [selected, setSelected] = useState([]);

  const availableDefaultKey = useMemo(() => {
    // PTZ layouts provide their camera key explicitly so entering the dedicated
    // camera page does not inherit the user's assigned rover. Waiting until the
    // source is actually advertised also handles the initial session load: an
    // unavailable key is never left selected, but it becomes the default as
    // soon as the server publishes that replay source.
    if (defaultSelectedKey && sources.some((source) => source.key === defaultSelectedKey)) {
      return defaultSelectedKey;
    }
    const roverKey = assignmentRoverId ? `rover:${assignmentRoverId}` : null;
    if (roverKey && sources.some((source) => source.key === roverKey)) {
      return roverKey;
    }
    return null;
  }, [assignmentRoverId, defaultSelectedKey, sources]);
  const defaults = useMemo(() => (availableDefaultKey ? [availableDefaultKey] : []), [availableDefaultKey]);

  useEffect(() => {
    // Assignment changes replace the default selection, but identical defaults
    // should not create a fresh array because that would force all source
    // checkboxes to commit with the same checked values.
    setSelected((prev) => (shallowArrayEqual(prev, defaults) ? prev : defaults));
  }, [defaults]);

  useEffect(() => {
    const allowed = new Set(sources.map((source) => source.key));
    setSelected((prev) => {
      const next = prev.filter((key) => allowed.has(key));

      // Pruning is only meaningful when a selected source disappeared. Returning
      // the existing array for the common no-op path stops this effect from
      // scheduling a render after every parent/session render.
      return shallowArrayEqual(prev, next) ? prev : next;
    });
  }, [sources]);

  const grouped = useMemo(() => {
    return {
      rovers: sources.filter((source) => source.type === 'rover'),
      // PTZ is presented with room cameras because there is only one fixed room
      // PTZ camera and it should not create a separate source category.
      rooms: sources.filter((source) => source.type === 'room' || source.type === 'ptz'),
    };
  }, [sources]);

  const selectedSet = useMemo(() => {
    // Checkbox rendering asks the same membership question for every source.
    // A Set avoids repeated linear scans and, more importantly, gives memoized
    // child lists a stable value while the selected keys have not changed.
    return new Set(selected);
  }, [selected]);
  const selectedSources = useMemo(() => sources.filter((source) => selectedSet.has(source.key)), [selectedSet, sources]);
  const toggleKey = useCallback((key) => {
    setSelected((prev) => {
      return prev.includes(key) ? prev.filter((value) => value !== key) : [...prev, key];
    });
  }, []);

  return { grouped, selected, selectedSources, selectedSet, toggleKey };
}
