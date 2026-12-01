// AUD-982: inline line-art for the assistant tab. Everything uses
// currentColor / the accent token so it follows the light and dark themes;
// no external images and no icon dependency.

export type IconName =
  | 'calendar'
  | 'layers'
  | 'newspaper'
  | 'bell'
  | 'trending-up'
  | 'search'
  | 'plus'
  | 'send'
  | 'dots'
  | 'pencil'
  | 'trash'
  | 'chat'

const PATHS: Record<IconName, React.ReactNode> = {
  calendar: (
    <>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </>
  ),
  layers: (
    <>
      <path d="m12 2 10 5-10 5L2 7z" />
      <path d="m2 12 10 5 10-5" />
      <path d="m2 17 10 5 10-5" />
    </>
  ),
  newspaper: (
    <>
      <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
      <path d="M18 14h-8M15 18h-5M10 6h8v4h-8z" />
    </>
  ),
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),
  'trending-up': (
    <>
      <path d="m22 7-8.5 8.5-5-5L2 17" />
      <path d="M16 7h6v6" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  send: (
    <>
      <path d="m22 2-7 20-4-9-9-4z" />
      <path d="M22 2 11 13" />
    </>
  ),
  dots: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  pencil: <path d="M17 3a2.83 2.83 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z" />,
  trash: (
    <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
  ),
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
}

/** Preset id → icon; unknown ids get the generic chat icon. */
const PRESET_ICONS: Record<string, IconName> = {
  daily_brief: 'calendar',
  concentration_risk: 'layers',
  news_impact: 'newspaper',
  alert_triage: 'bell',
  biggest_movers: 'trending-up',
  asset_deep_dive: 'search',
}

export function presetIcon(id: string): IconName {
  return PRESET_ICONS[id] ?? 'chat'
}

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="assistant-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  )
}

/** Orbit line-art with an Ethereum mark in the centre. */
export function OrbitHero() {
  return (
    <svg
      className="assistant-hero-art"
      viewBox="0 0 240 180"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-testid="assistant-hero-art"
    >
      <g transform="translate(120 90)">
        <ellipse rx="108" ry="40" strokeDasharray="1 7" opacity="0.7" transform="rotate(-18)" />
        <ellipse rx="92" ry="30" opacity="0.55" transform="rotate(24)" />
        <ellipse rx="64" ry="64" strokeDasharray="1 7" opacity="0.5" />
        <circle cx="-96" cy="-12" r="4" fill="var(--accent)" stroke="none" />
        <circle cx="84" cy="-46" r="3" fill="var(--accent)" stroke="none" />
        <circle cx="62" cy="52" r="3.5" fill="var(--accent)" stroke="none" />
        <circle cx="-48" cy="46" r="2.5" fill="var(--accent)" stroke="none" />
        <g stroke="var(--accent)" strokeWidth="2">
          <path d="M0 -34 19 -2 0 8 -19 -2Z" />
          <path d="M-19 6 0 16 19 6 0 36Z" />
        </g>
      </g>
    </svg>
  )
}
