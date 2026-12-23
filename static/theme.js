// Set the palette before styles load. Appearance changes never touch timer state.
(() => {
  'use strict';
  const THEME = 'dlpromo_theme', CLOCK = 'dlpromo_clock';
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const colors = {coast:'#f6f7f5', night:'#111d29', pixel:'#f6f7f2', constructivist:'#ffd100'};
  const clocks = {standard:'标准', typewriter:'打字机', digital:'数码管'};
  const read = key => { try { return localStorage.getItem(key); } catch { return ''; } };
  const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* session only */ } };
  function apply() {
    const preference = read(THEME);
    const theme = preference === 'auto' ? (system.matches ? 'night' : 'coast')
      : Object.hasOwn(colors, preference) ? preference : 'coast';
    const clock = read(CLOCK);
    root.dataset.theme = theme;
    root.dataset.clock = Object.hasOwn(clocks,clock) ? clock : theme === 'constructivist' ? 'digital' : 'standard';
    document.querySelector('meta[name="theme-color"]').content = colors[theme];
    document.querySelectorAll('[data-theme-select]').forEach(el => { el.value = preference === 'auto' ? 'auto' : theme; });
    document.querySelectorAll('[data-clock-select]').forEach(el => { el.value = root.dataset.clock; });
    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    toggle.title = theme === 'night' ? '切换日间主题' : '切换夜间主题';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.querySelector('use').setAttribute('href',theme === 'night' ? '#i-day' : '#i-night');
  }
  apply();
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-theme-select]').forEach(select => {
      select.onchange = () => { save(THEME, select.value); apply(); };
    });
    document.querySelectorAll('[data-clock-select]').forEach(select => {
      for (const [value, name] of Object.entries(clocks)) select.add(new Option(name, value));
      select.onchange = () => { save(CLOCK, select.value); apply(); };
    });
    document.getElementById('themeToggle').onclick = () => {
      if (root.dataset.theme === 'night') save(THEME, read('dlpromo_day') || 'coast');
      else {
        save('dlpromo_day',root.dataset.theme);
        save(THEME,'night');
      }
      apply();
    };
    apply();
  });
  system.addEventListener?.('change',apply);
  window.addEventListener('storage', event => {
    if ([THEME,CLOCK,null].includes(event.key)) apply();
  });
})();
