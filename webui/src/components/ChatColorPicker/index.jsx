// Chat Color Picker
// Purpose: Tiny swatch that opens the browser's color picker for this user's chat text color.
// Scope: Shared by every chat composer; ChatContext attaches the saved color to outgoing messages.
import { useSettingsNamespace } from '../../settings/index.js';
import { DEFAULT_CHAT_TEXT_COLOR } from '../../settings/namespaces.js';

export default function ChatColorPicker({ disabled = false, className = '' }) {
  const { value, save } = useSettingsNamespace('chat');
  return (
    <input
      type="color"
      value={value.textColor ?? DEFAULT_CHAT_TEXT_COLOR}
      onChange={(event) => save({ textColor: event.target.value })}
      disabled={disabled}
      title="Message text color"
      aria-label="Message text color"
      // Browsers pad and border the native swatch, which would swallow most of a square this small.
      className={`h-4 w-4 shrink-0 cursor-pointer appearance-none self-center border border-neutral-500 bg-transparent p-0 disabled:opacity-50 [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 ${className}`}
    />
  );
}
