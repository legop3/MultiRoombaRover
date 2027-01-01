// Settings Group Label
// Purpose: Renders the section labels shared by the input settings cards.
export default function SettingsGroupLabel({ children }) {
  // Group labels stay at the app's normal small-panel scale, but use white text so they are
  // readable without resorting to oversized type or all-caps styling.
  return <p className="mx-auto w-full max-w-lg text-sm font-semibold text-white">{children}</p>;
}
