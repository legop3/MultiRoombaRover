// Chat Color Picker
// Purpose: Tiny swatch that opens the browser's color picker for this user's chat text color.
// Scope: Used by the chat panel composer; ChatContext attaches the saved color to outgoing messages.
import { useSettingsNamespace } from '../../core/settings/index.js';
import { DEFAULT_CHAT_TEXT_COLOR } from '../../core/settings/namespaces.js';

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
      className={`field-input h-auto w-7.5 contain-size shrink-0 cursor-pointer appearance-none self-stretch disabled:opacity-50 [&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 ${className}`}
    />
  );
}
