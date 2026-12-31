// Social Button
// Purpose: Defines the Social Button module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import * as FaIcons from 'react-icons/fa';
import { FaLink } from 'react-icons/fa';
import { useSessionSelector } from '../../core/session/SessionContext.jsx';
import { getSocialById } from './socials.js';
import { trackAnalyticsEvent } from '../../core/analytics/index.js';

function sanitizeCssColor(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (/^(rgb|rgba|hsl|hsla)\([^)]+\)$/.test(trimmed)) return trimmed;
  return null;
}

function resolveIcon(iconName) {
  if (typeof iconName !== 'string' || !iconName.trim()) return FaLink;
  const icon = FaIcons[iconName.trim()];
  return typeof icon === 'function' ? icon : FaLink;
}

export default function SocialButton({ id = null, label }) {
  const socialFromId = useSessionSelector((state) => (id ? getSocialById(state, id) : null));
  const resolvedUrl = socialFromId?.url || null;
  if (!resolvedUrl) return null;
  const resolvedIcon = socialFromId?.icon || null;
  const resolvedColor = socialFromId?.color || null;
  const Icon = resolveIcon(resolvedIcon);
  const bgColor = sanitizeCssColor(resolvedColor);
  const text = label || socialFromId?.label || 'Link';

  return (
    <a
      href={resolvedUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={text}
      onClick={() => {
        trackAnalyticsEvent('social_link_clicked', {
          destination: id || 'custom',
          label: text,
          layout: 'stacked',
        });
      }}
      className="grid h-full min-h-0 w-full place-items-center rounded-md bg-slate-700 px-0.5 pb-3 text-center text-sm font-medium text-white transition hover:opacity-90"
      style={bgColor ? { backgroundColor: bgColor } : undefined}
    >
      <span className="flex h-full w-full max-w-full flex-col items-center justify-between text-center leading-tight">
        <span className="flex min-h-0 flex-1 items-center justify-center">
          <Icon className="shrink-0" style={{ fontSize: 'clamp(1rem, 2.2vh + 1.2vw, 2rem)' }} />
        </span>
        <span className="w-full wrap-break-word leading-tight">{text}</span>
      </span>
    </a>
  );
}
