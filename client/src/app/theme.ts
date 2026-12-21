/** Follows the system colour scheme. A user preference (light/dark/system) is added in Phase 6. */
export function applySystemTheme(): void {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = () => document.documentElement.classList.toggle('dark', media.matches);
  apply();
  media.addEventListener('change', apply);
}
