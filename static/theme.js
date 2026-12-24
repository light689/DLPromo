// Set the palette before styles load. Appearance changes never touch timer state.
(() => {
  'use strict';
  const THEME = 'dlpromo_theme', CLOCK = 'dlpromo_clock';
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const colors = {coast:'#f6f7f5', night:'#111d29', pixel:'#f6f7f2', constructivist:'#ffd100'};
  const clocks = {standard:'标准', matrix:'像素', typewriter:'打字机', digital:'数码管'};
  const read = key => { try { return localStorage.getItem(key); } catch { return ''; } };
  const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* session only */ } };
  const scenes = ['valley','study','cape','orbit'];
  function resolveTheme(preference) {
    if (preference==='auto') return system.matches ? 'night' : 'coast';
    if (preference==='dusk') {
      const hour = new Date().getHours();
      return hour>=6 && hour<18 ? 'coast' : 'night';
    }
    return Object.hasOwn(colors, preference) ? preference : 'coast';
  }
  function scene() {
    const pref = read('dlpromo_scene');
    if (pref === 'daily') {
      const d = new Date();
      return scenes[Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()) / 86400000) % scenes.length];
    }
    return scenes.includes(pref) ? pref : 'valley';
  }
  function apply() {
    const preference = read(THEME);
    const theme = resolveTheme(preference);
    const clock = read(CLOCK);
    root.dataset.theme = theme;
    root.dataset.scene = scene();
    root.dataset.motion = read('dlpromo_motion') === 'off' ? 'off' : 'on';
    root.dataset.framing = read('dlpromo_panorama')==='true' ? 'panorama' : 'large';
    root.dataset.clock = Object.hasOwn(clocks,clock) ? clock : theme === 'constructivist' ? 'digital' : 'standard';
    const paper = {valley:{coast:'#fbfaf6',night:'#191824'},study:{coast:'#faf9f3',night:'#181d2a'},
      orbit:{coast:'#f7f8fc',night:'#13172a'}};
    document.querySelector('meta[name="theme-color"]').content = paper[root.dataset.scene]?.[theme] || colors[theme];
    document.querySelectorAll('[data-theme-select]').forEach(el => { el.value = ['auto','dusk'].includes(preference) ? preference : theme; });
    document.querySelectorAll('[data-clock-select]').forEach(el => { el.value = root.dataset.clock; });
    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    toggle.title = theme === 'night' ? '切换日间主题' : '切换夜间主题';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.querySelector('use').setAttribute('href',theme === 'night' ? '#i-day' : '#i-night');
    document.dispatchEvent(new Event('appearancechange'));
  }
  window.scenery = {
    clocks,
    get daily() { return read('dlpromo_scene') === 'daily'; },
    choose(value) { save('dlpromo_scene', value); apply(); },
    clock(value) { save(CLOCK,value); apply(); },
    motion(enabled) { save('dlpromo_motion',enabled?'on':'off'); apply(); },
    panorama(enabled) { save('dlpromo_panorama',String(enabled)); apply(); },
    refresh() { if (scene() !== root.dataset.scene || resolveTheme(read(THEME))!==root.dataset.theme) apply(); }
  };
  apply();
  document.addEventListener('DOMContentLoaded', () => {
    const list = document.querySelector('[data-theme-select]').options;
    for (const option of list) document.getElementById('sceneTheme').add(option.cloneNode(true));
    document.querySelectorAll('[data-theme-select]').forEach(select => {
      select.onchange = () => { save(THEME, select.value); apply(); };
    });
    document.querySelectorAll('[data-clock-select]').forEach(select => {
      for (const [value, name] of Object.entries(clocks)) select.add(new Option(name, value));
      select.onchange = () => scenery.clock(select.value);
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
    if ([THEME,CLOCK,'dlpromo_scene','dlpromo_motion','dlpromo_panorama',null].includes(event.key)) apply();
  });
})();
