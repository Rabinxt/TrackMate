/** Product branding, configurable in one place (spec §1). Colours live in styles/index.css. */
export const brand = {
  name: import.meta.env.VITE_APP_NAME ?? 'TrackMate AI',
  tagline: 'Your goals. Your plan. One intelligent tracker.',
  logoSrc: '/favicon.svg',
} as const;
