// Theme Settings
// Purpose: Lets the user preview page background themes and save one.
import { useEffect, useState } from 'react';
import { useSettingsNamespace } from '../../core/settings/index.js';
import CardFrame from '../../ui/CardFrame.jsx';
import { PAGE_THEME_OPTIONS, getPageTheme, getPageThemeClass, normalizePageThemeKey } from '../../ui/themes/index.js';

function ThemePreviewCard({ title, className = '' }) {
  // Use the production CardFrame rather than a lookalike rectangle. This makes the demonstration
  // honest about borders, opaque card surfaces, and the exact amount of theme visible in a gap.
  return (
    <CardFrame
      title={title}
      className={className}
      bodyClassName="flex min-h-0 flex-1 flex-col justify-center gap-1 p-1"
      fillHeight
    >
      {/* Neutral placeholder lines suggest real panel content without making the preview look like
          an interactive control surface or tying it to any one driver/PTZ layout. */}
      <div className="h-1.5 w-4/5 rounded-full bg-neutral-600/80" />
      <div className="h-1.5 w-3/5 rounded-full bg-neutral-700/90" />
    </CardFrame>
  );
}

export default function ThemeSettings() {
  const { value: pageSettings, save: savePageSettings } = useSettingsNamespace('page');
  const savedPageThemeKey = normalizePageThemeKey(pageSettings.backgroundTheme);
  const [previewPageThemeKey, setPreviewPageThemeKey] = useState(savedPageThemeKey);
  const previewPageTheme = getPageTheme(previewPageThemeKey);
  const savedPageTheme = getPageTheme(savedPageThemeKey);
  const hasUnsavedPageTheme = previewPageThemeKey !== savedPageThemeKey;

  useEffect(() => {
    // Settings load after the provider mounts and can also be replaced by an incoming inter-instance
    // transfer. Resynchronize only when the persisted key changes; browsing the local preview does
    // not touch pageSettings, so Previous/Next choices are not accidentally reset.
    setPreviewPageThemeKey(savedPageThemeKey);
  }, [savedPageThemeKey]);

  const movePageThemePreview = (direction) => {
    const currentIndex = PAGE_THEME_OPTIONS.findIndex((theme) => theme.key === previewPageThemeKey);
    const safeIndex = currentIndex >= 0 ? currentIndex : 0;
    // Theme browsing wraps in both directions so the Back and Next buttons remain useful at the
    // ends of the catalog instead of forcing the user to reverse through every previous option.
    const nextIndex = (safeIndex + direction + PAGE_THEME_OPTIONS.length) % PAGE_THEME_OPTIONS.length;
    setPreviewPageThemeKey(PAGE_THEME_OPTIONS[nextIndex].key);
  };

  const handlePageThemeSelect = (event) => {
    setPreviewPageThemeKey(normalizePageThemeKey(event.target.value));
  };

  const handlePageThemeSave = () => {
    // Browsing is intentionally local. Persist only this explicit choice so opening Page settings
    // and experimenting with patterns cannot unexpectedly alter the driver or PTZ page background.
    savePageSettings({ backgroundTheme: previewPageThemeKey });
  };

  return (
    <CardFrame
      title="Background theme"
      className="col-span-full"
      bodyClassName="space-y-1.5 p-1 text-sm"
    >
      {/* The selector owns a full row at narrow widths. Navigation is a
          separate flex row so neither button can squeeze the select text. */}
      <div className="flex flex-col gap-1.5">
        <select
          aria-label="Preview background theme"
          value={previewPageThemeKey}
          onChange={handlePageThemeSelect}
          className="field-input w-full min-w-0 px-1 py-0.5 text-sm"
        >
          {PAGE_THEME_OPTIONS.map((theme) => (
            <option key={theme.key} value={theme.key}>
              {theme.label}
            </option>
          ))}
        </select>
        <div className="flex gap-1.5">
          <button
            type="button"
            className="button-dark min-w-0 flex-1 text-sm"
            onClick={() => movePageThemePreview(-1)}
          >
            Back
          </button>
          <button
            type="button"
            className="button-dark min-w-0 flex-1 text-sm"
            onClick={() => movePageThemePreview(1)}
          >
            Next
          </button>
        </div>
      </div>

      {/* This miniature layout contains both a full-height vertical seam and horizontal
          seams between stacked cards. It exercises the exact gap directions the artwork
          must serve on the driver and PTZ pages. */}
      <div
        className={`page-theme-preview flex h-48 flex-col gap-0.5 overflow-hidden rounded-sm border border-neutral-500/70 p-0.5 @[28rem]:grid @[28rem]:h-32 @[28rem]:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)_minmax(0,0.85fr)] @[28rem]:grid-rows-2 ${getPageThemeClass(previewPageThemeKey)}`}
      >
        <ThemePreviewCard title="Video" className="row-span-2" />
        <ThemePreviewCard title="Controls" />
        <ThemePreviewCard title="Queue" />
        <ThemePreviewCard title="Chat" className="col-span-2" />
      </div>

      <div className="flex flex-col items-stretch gap-1.5 @lg:flex-row @lg:items-center @lg:justify-between">
        <p className="min-w-0 text-xs text-white">
          Previewing <span className="font-semibold">{previewPageTheme.label}</span>
          {hasUnsavedPageTheme ? (
            <span className="text-slate-300">; saved theme is {savedPageTheme.label}.</span>
          ) : (
            <span className="text-slate-300">; this is your saved theme.</span>
          )}
        </p>
        <button
          type="button"
          className="button-dark w-full text-sm disabled:cursor-default disabled:opacity-45 @lg:w-auto @lg:min-w-24"
          disabled={!hasUnsavedPageTheme}
          onClick={handlePageThemeSave}
        >
          Save theme
        </button>
      </div>
    </CardFrame>
  );
}
