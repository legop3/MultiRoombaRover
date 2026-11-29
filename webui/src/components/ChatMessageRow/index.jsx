// Chat Message Row
// Purpose: Defines the Chat Message Row module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useLayoutEffect, useRef, useState } from 'react';
import { FaDiscord } from 'react-icons/fa';
import Linkify from 'linkify-react';
import { useSessionSelector } from '../../context/SessionContext.jsx';
import RoverLabel from '../RoverLabel/index.jsx';
import ChatEmbeds from './ChatEmbeds.jsx';

const LINK_OPTIONS = {
  target: '_blank',
  rel: 'noopener noreferrer',
  className: 'text-sky-300 underline break-all',
};

// Keep unreasonably long rows clipped to 4 lines until expanded. Clipping is
// purely visual: the full text stays in the DOM. `lh` ties the cap to the row's
// line-height so it tracks `leading-tight` without hard-coding font metrics;
// `max-height` + `overflow-hidden` (not `line-clamp`) keeps `scrollHeight`
// reliable for the overflow check below. The `4` must stay a literal for
// Tailwind to emit `max-h-[4lh]`.
const CLIP_CLASS = 'max-h-[4lh] overflow-hidden';

function roleColors(role) {
  switch (role) {
    case 'admin':
    case 'lockdown':
      return 'text-amber-300';
    case 'spectator':
      return 'text-slate-400';
    default:
      return 'text-sky-300';
  }
}

function isBotMessage(message) {
  return Boolean(message?.bot);
}

function formatTime(ts) {
  const date = new Date(ts);
  return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
}

function displayName(message) {
  return message.nickname || message.socketId?.slice(0, 6) || 'unknown';
}

// The chat rows use py-0.5 for their compact vertical rhythm, but the desired avatar
// treatment is edge-to-edge inside that same row height. The negative vertical margin
// lets the image cover the row padding visually without increasing the row's measured
// height, while the matching calc() size keeps the avatar square after adding that
// top/bottom coverage.
const CHAT_ROW_FULL_HEIGHT_AVATAR_CLASS =
  '-my-0.5 flex h-5 w-5 shrink-0 overflow-hidden rounded-none';

function DiscordAvatar({ guildIconUrl, userAvatarUrl, label }) {
  if (!guildIconUrl && !userAvatarUrl) return null;
  return (
    <span
      className={CHAT_ROW_FULL_HEIGHT_AVATAR_CLASS}
      title={label}
    >
      <span
        // Empty Discord icon halves stay transparent so missing image data does
        // not draw a boxed placeholder behind the remaining chat row identity.
        // The half-width spans are still kept because a Discord identity may
        // provide only one side of the combined guild/user avatar, and preserving
        // the split layout avoids changing the icon footprint between states.
        className={`h-full w-1/2 ${guildIconUrl ? 'bg-cover' : ''}`}
        style={
          guildIconUrl
            ? {
                backgroundImage: `url(${guildIconUrl})`,
                backgroundPosition: 'left center',
                backgroundSize: '200% 100%',
              }
            : undefined
        }
      />
      <span
        // This side mirrors the guild half above: transparent when absent, but
        // still occupying half the avatar slot so partial Discord avatar data
        // does not cause the rendered identity row to shift horizontally.
        className={`h-full w-1/2 ${userAvatarUrl ? 'bg-cover' : ''}`}
        style={
          userAvatarUrl
            ? {
                backgroundImage: `url(${userAvatarUrl})`,
                backgroundPosition: 'right center',
                backgroundSize: '200% 100%',
              }
            : undefined
        }
      />
    </span>
  );
}

function ProfileAvatar({ imageUrl, label }) {
  if (!imageUrl) return null;
  return (
    <span
      className={CHAT_ROW_FULL_HEIGHT_AVATAR_CLASS}
      title={label}
    >
      <span
        className="h-full w-full bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: `url(${imageUrl})` }}
      />
    </span>
  );
}

export function ChatIdentity({ message, toolsToggle = null }) {
  const discordLabel = message.fromDiscord
    ? `${message.discordGuildName || 'Discord'} · ${displayName(message)}`
    : null;
  const isBot = isBotMessage(message);
  const nameClass = isBot ? 'text-emerald-300' : roleColors(message.role);
  return (
    <span className="inline-flex min-w-0 items-center gap-0.5 align-middle">
      {message.fromDiscord ? (
        <FaDiscord className="h-4 w-4 shrink-0 text-indigo-200" />
      ) : null}
      <span className={`font-semibold text-[0.85rem] ${nameClass}`}>
        {displayName(message)}
      </span>
      <ProfileAvatar imageUrl={message.profileImage} label={discordLabel || displayName(message)} />
      {!message.profileImage ? (
        <DiscordAvatar
          guildIconUrl={message.discordGuildIconUrl}
          userAvatarUrl={message.discordUserAvatarUrl}
          label={discordLabel}
        />
      ) : null}
      {isBot ? (
        <span className="shrink-0 rounded-sm bg-emerald-900/60 px-1 text-[0.65rem] font-semibold uppercase tracking-wide text-white">
          bot
        </span>
      ) : null}
      {(message.roverId || message.operatingModeDisplay) && (
        <RoverLabel
          roverId={message.roverId}
          name={message.operatingModeDisplay?.name || message.roverName}
          color={message.operatingModeDisplay?.color || message.roverColor}
          fallback={message.roverId}
          className="shrink-0 text-[0.7rem]"
        />
      )}
      {toolsToggle}
    </span>
  );
}

function chatRowClass(message, variant = 'message') {
  // Typing indicators intentionally reuse the normal chat row shell so avatar,
  // nickname, rover identity, and Discord identity all stay visually aligned
  // with real chat messages. The darker slate treatment separates the temporary
  // "typing..." state without requiring a second component with duplicated
  // identity markup.
  if (variant === 'typing') {
    return 'flex flex-col gap-0.5 rounded-md border border-slate-600/40 bg-slate-900/40 px-0.5 py-0.5 text-sm text-neutral-100 italic opacity-80';
  }
  if (isBotMessage(message)) {
    return 'flex flex-col gap-0.5 rounded-md border border-emerald-500/40 bg-emerald-950 px-0.5 py-0.5 text-sm text-neutral-100';
  }
  const isAdmin =
    message.role === 'admin' || message.role === 'lockdown';
  return `flex flex-col gap-0.5 rounded-md bg-neutral-800 px-0.5 py-0.5 text-sm text-neutral-100 ${
    isAdmin
      ? 'border border-amber-400/30'
      : message.fromDiscord
        ? 'border border-indigo-400/30 bg-indigo-950'
        : ''
  }`;
}

export default function ChatMessageRow({ message, variant = 'message' }) {
  const isBot = isBotMessage(message);
  const isTyping = variant === 'typing';
  const role = useSessionSelector((state) => state.session?.role || null);
  const isSpectator = role === 'spectator';
  const [open, setOpen] = useState(false);
  // Message truncation is separate from tool expansion: `expanded` reveals a
  // visually clipped long message; `open` reveals tool-call details.
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const textRef = useRef(null);
  // Typing payloads are transient presence events, not persisted chat messages.
  // Treating them as a row variant prevents tool expansion and message-specific
  // controls from appearing if a future typing payload happens to carry fields
  // that overlap with stored chat message data.
  const toolCalls = !isTyping && Array.isArray(message?.toolCalls) ? message.toolCalls : [];
  const hasToolCalls = toolCalls.length > 0;
  // Spectator chat should expose tool details without requiring interaction, but
  // only rows that actually contain tools need the expanded two-section layout.
  // Without this guard, ordinary spectator chat messages render the sender and
  // message body on separate lines simply because the spectator role forces the
  // row open even when there is no dropdown content to show.
  const isOpen = hasToolCalls && (isSpectator || open);
  const hasText = Boolean(String(message?.text || '').trim());
  const rowText = isTyping ? 'typing...' : message.text;
  // Clip whenever collapsed, not only once overflow is known: a constrained
  // element is what makes scrollHeight > clientHeight detectable.
  const collapsed = !expanded && !isTyping;
  const setTextRef = (el) => {
    textRef.current = el;
  };
  // Truncation is measured, not guessed from text length, because wrapping
  // depends on rendered width. Re-check when the text or layout mode changes;
  // skip while expanded so an unclipped element does not clear `overflowing`.
  // `max-height` + `overflow: hidden` never shrink scrollHeight, so clipped
  // rows still report overflow correctly.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;
    setOverflowing(el.scrollHeight > el.clientHeight + 1);
  }, [expanded, rowText, isOpen]);
  const toolsToggle =
    hasToolCalls ? (
      <button
        type="button"
        className="shrink-0 rounded-sm border border-slate-600/70 bg-slate-800/60 px-1 py-px text-[0.65rem] text-slate-200 hover:bg-slate-700/70"
        onClick={() => {
          if (isSpectator) return;
          setOpen((v) => !v);
        }}
      >
        {isOpen ? '▼' : '▶'} Tools ({toolCalls.length})
      </button>
    ) : null;
  return (
    <div className={chatRowClass(message, variant)}>
      <div className="flex w-full items-start gap-0.5">
        <span
          ref={!isOpen ? setTextRef : null}
          className={`min-w-0 max-w-[80vw] flex-1 wrap-break-word leading-tight whitespace-pre-wrap ${isBot ? 'text-emerald-100' : 'text-slate-100'} ${collapsed && !isOpen ? CLIP_CLASS : ''}`}
        >
          <ChatIdentity message={message} toolsToggle={toolsToggle} />
          {!isOpen && (hasText || isTyping) ? (
            <Linkify options={LINK_OPTIONS}>{` ${rowText}`}</Linkify>
          ) : null}
        </span>
        {!isTyping ? (
          <span className="shrink-0 text-[0.65rem] text-slate-400/60">
            {formatTime(message.ts)}
          </span>
        ) : null}
      </div>
      {isOpen && hasToolCalls ? (
        <div className="w-full rounded-sm border border-slate-700/70 bg-slate-900/70 p-0.5 text-[0.68rem] text-slate-200">
          {toolCalls.map((entry, idx) => {
            const status = String(entry?.status || 'unknown');
            const statusLabel = status === 'ok' ? 'ok' : status === 'blocked' ? 'blocked' : status === 'error' ? 'error' : 'unknown';
            const argsText = JSON.stringify(entry?.args && typeof entry.args === 'object' ? entry.args : {});
            return (
              <div key={`${entry?.tool || 'tool'}-${idx}`} className="mb-0.5 last:mb-0">
                <div>{statusLabel} {entry?.tool || 'unknown'} args={argsText}</div>
                {entry?.error ? <div className="text-rose-300">error: {String(entry.error)}</div> : null}
              </div>
            );
          })}
        </div>
      ) : null}
      {isOpen && hasText ? (
        <div
          ref={isOpen ? setTextRef : null}
          className={`w-full wrap-break-word leading-tight whitespace-pre-wrap ${isBot ? 'text-emerald-100' : 'text-slate-100'} ${collapsed && isOpen ? CLIP_CLASS : ''}`}
        >
          <Linkify options={LINK_OPTIONS}>{message.text}</Linkify>
        </div>
      ) : null}
      {overflowing && !isTyping ? (
        <button
          type="button"
          className="shrink-0 self-start rounded-sm border border-slate-600/70 bg-slate-800/60 px-1 py-px text-[0.65rem] text-slate-200 hover:bg-slate-700/70"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      ) : null}
      {!isTyping && hasText ? <ChatEmbeds text={message.text} /> : null}
    </div>
  );
}
