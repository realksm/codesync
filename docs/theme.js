// Applies the saved or system theme before first paint, then wires the toggle.
(() => {
  const root = document.documentElement;
  let saved = null;
  try {
    saved = localStorage.getItem('codesync_site_theme');
  } catch {
    // Storage can be blocked; fall back to the system theme.
  }
  root.dataset.theme = saved || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');

  // Chrome on phones and tablets can't install extensions, so those visitors get a different button.
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) root.dataset.device = 'phone';

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('.theme-toggle');
    if (!button) return;
    const label = () => {
      const next = root.dataset.theme === 'dark' ? 'Light' : 'Dark';
      button.textContent = next;
      button.setAttribute('aria-label', `Switch to ${next.toLowerCase()} theme`);
    };
    label();
    button.hidden = false;
    button.addEventListener('click', () => {
      root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      label();
      try {
        localStorage.setItem('codesync_site_theme', root.dataset.theme);
      } catch {
        // The choice simply won't be remembered.
      }
    });
  });
})();
