// Each landscape is a local illustration. Small details move only while timing.
(() => {
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const choices = $$('#scenes button');
  for (const [style,label] of Object.entries(scenery.clocks)) {
    const b=document.createElement('button'),sample=document.createElement('b');
    b.dataset.dial=style;
    sample.setAttribute('aria-hidden','true');
    sample.append(...Array.from('25:00',c=>writeDigit(document.createElement('span'),c)));
    b.append(sample,label);
    b.onclick=()=>scenery.clock(style);
    $('#dialStyles').appendChild(b);
  }
  function showScene() {
    const {scene, theme, motion} = root.dataset;
    const poster = theme === 'constructivist';
    const title = choices.find(b=>b.dataset.land === scene).textContent;
    for(const b of choices) b.setAttribute('aria-pressed', String(b.dataset.land === scene));
    for(const b of $$('#dialStyles button')) b.setAttribute('aria-pressed', String(b.dataset.dial === root.dataset.clock));
    $('#panorama').checked=root.dataset.framing==='panorama';
    $('#panoramaSetting').hidden=poster;
    $('#rotateScene').checked = scenery.daily;
    $('#sceneMotion').checked = motion !== 'off';
    $('#sceneMotion').disabled = reduced.matches;
    for(const el of $$('[data-scene-label]')) {
      el.textContent = poster ? '构成主义海报' : (scenery.daily ? '每日 · ' : '') + title;
    }
    $('#sceneHint').textContent = poster ? '构成主义主题使用海报。切到其他主题后会显示所选风景。' :
      (scenery.daily ? '每天按本地日期轮换。手动选景会关闭轮换。' :
        $('#sceneTheme').value==='dusk' ? '每天 06:00 切到日光，18:00 切到月夜。' : '风景随日光和月夜主题切换，离线也可用。') +
      (reduced.matches ? '系统已开启减少动态效果。' : '');
    $('.scene-open').title = '切换风景 · '+title;
  }
  for (const b of choices) b.onclick = () => scenery.choose(b.dataset.land);
  $('#rotateScene').onchange = e => scenery.choose(e.target.checked ? 'daily' : root.dataset.scene);
  $('#sceneMotion').onchange = e => scenery.motion(e.target.checked);
  $('#panorama').onchange = e => scenery.panorama(e.target.checked);
  document.addEventListener('appearancechange',showScene);
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) scenery.refresh(); });
  reduced.addEventListener?.('change',showScene);
  showScene();

  // Positions are percentages of the illustration, not of the cropped viewport.
  const points = {
    cape:[[52,66],[61,78],[55,79],[64,67],[58,85],[67,76],[59,72],[49,84]],
    valley:[[63,73],[72,70],[79,41],[91,55],[85,60],[67,48],[59,40],[94,70]],
    study:[[54,32],[59,37],[67,23],[73,33],[77,13],[82,23],[69,39],[86,42]],
    orbit:[[43,15],[50,27],[63,18],[68,35],[84,12],[72,76],[86,66],[59,81]]
  };
  for (const target of $$('.landscape')) {
    const plane = document.createElement('div');
    plane.className = 'weather';
    for(let i=0;i<8;i++) {
      const speck=document.createElement('i');
      for(const [land,pts] of Object.entries(points)) {
        speck.style.setProperty('--'+land+'-x',pts[i][0]+'%');
        speck.style.setProperty('--'+land+'-y',pts[i][1]+'%');
      }
      speck.style.setProperty('--delay',-i*1.83+'s');
      speck.style.setProperty('--speed',6+(i%3)*1.5+'s');
      plane.appendChild(speck);
    }
    target.appendChild(plane);
  }
})();
