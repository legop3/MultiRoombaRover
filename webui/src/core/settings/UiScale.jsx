// UI Scale
// Purpose: Applies this browser's saved UI scale to every route.
import { useLayoutEffect } from 'react';
import { useSettingsNamespace } from './SettingsProvider.jsx';

export default function UiScale() {
  const { value: pageSettings } = useSettingsNamespace('page');

  useLayoutEffect(() => {
    // index.css zooms the whole page by this value and uses it to correct screen-sized elements.
    document.documentElement.style.setProperty('--ui-scale', pageSettings.uiScale / 100);
  }, [pageSettings.uiScale]);

  return null;
}
