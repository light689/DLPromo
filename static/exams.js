// A snapshot stores time already used, never a deadline that ticks while closed.
window.examTimer = (() => {
  const key='dlpromo_exams_v1';
  let exams=readLocal(key,[]), running=null, fullscreen=null, editing=null;
  let previous=0, interval=null, lastSaved=0;
  const left = exam => Math.max(0,Math.ceil((exam.duration-exam.used)/1000));
  const clock = n => pad(Math.floor(n/3600))+':'+pad(Math.floor(n/60)%60)+':'+pad(n%60);
  const list=$('#examList'), bar=$('#examBar');
  function save() {
    try {
      localStorage.setItem(key,JSON.stringify(exams));
      lastSaved=performance.now();
    } catch {
      stop();
      toast('无法保存进度，请检查本机存储空间','err');
      return false;
    }
    return true;
  }
  function stop() {
    clearInterval(interval);
    interval=null;
    running=null;
    syncWakeLock();
  }
  function updateBar() {
    bar.hidden=!running || document.body.dataset.view==='exams';
    if (!running) return;
    $('a',bar).textContent='考试 · '+running.name;
    $('b',bar).textContent=clock(left(running));
  }
  function renderFullscreen() {
    if (!fullscreen) return false;
    const n=left(fullscreen), active=fullscreen===running;
    const layer=$('#fsLayer');
    layer.classList.add('exam-screen');
    layer.classList.toggle('exam-playing',active);
    layer.style.setProperty('--elapsed',100*fullscreen.used/fullscreen.duration+'%');
    displayTime($('#fsTime'),clock(n));
    $('#fsTime').setAttribute('aria-label','剩余 '+clock(n));
    $('#fsSub').textContent=!n?'考试结束':active?'考试模拟':fullscreen.used?'考试已暂停':'准备考试';
    $('#fsTask').textContent=fullscreen.name;
    $('#fsHint').textContent=!n?'点击返回':active?'点击暂停':fullscreen.used?'点击继续':'点击开始';
    return true;
  }
  function leaveFullscreen() {
    fullscreen=null;
    $('#fsLayer').classList.remove('exam-screen','exam-playing');
    $('#fsLayer').style.removeProperty('--elapsed');
  }
  function renderList() {
    list.innerHTML=exams.map((exam,i)=>{
      const n=left(exam), active=exam===running;
      const status=!n?'已完成':active?'考试中':exam.used?'已暂停':'未开始';
      const label=!n?'重新考试':active?'暂停':exam.used?'继续':'开始';
      const mins=exam.duration/60000;
      const duration=(mins>=60?Math.floor(mins/60)+' 小时 ':'')+(mins%60?mins%60+' 分钟':'');
      return '<article class="exam-item'+(active?' active':'')+'" data-exam="'+i+'">'
        +'<div class="exam-title"><h3>'+escapeHtml(exam.name)+'</h3><button class="icon-btn" data-exam-action="edit" aria-label="编辑考试">'+icon('pencil')+'</button></div>'
        +'<span class="muted">'+status+' · '+duration+'</span>'
        +'<div class="exam-time" role="timer">'+clock(n)+'</div>'
        +'<progress max="'+exam.duration+'" value="'+exam.used+'" aria-label="考试进度"></progress>'
        +'<div class="exam-buttons"><button class="btn primary" data-exam-action="toggle">'+icon(active?'pause':n?'play':'refresh')+label+'</button>'
        +(n?'<button class="icon-btn" data-exam-action="full" aria-label="考试全屏">'+icon('full')+'</button>':'')+'</div></article>';
    }).join('') || '<div class="empty"><img width="124" height="70" alt="" src="/static/still-life.svg"><p>新建第一场考试，默认时长 2 小时</p></div>';
    updateBar();
    renderFullscreen();
  }
  function advance() {
    if (!running) return;
    const now=performance.now();
    running.used=Math.min(running.duration,running.used+now-previous);
    previous=now;
    if (!left(running)) {
      const name=running.name;
      stop();save();renderList();
      playWhistle();notify('考试结束',name);toast('考试时间到 · '+name);
    }
  }
  function tickExam() {
    const before=running && left(running);
    advance();
    if (!running) return;
    if (performance.now()-lastSaved>=1000 && !save()) { renderList();return; }
    if (left(running)===before) return;
    const row=$('.exam-item.active',list);
    $('.exam-time',row).textContent=clock(left(running));
    $('progress',row).value=running.used;
    updateBar();
    renderFullscreen();
  }
  function pause() {
    if (!running) return;
    advance();
    if (running) { stop(); save(); renderList(); }
  }
  function toggle(exam) {
    if (running===exam) { pause(); return; }
    if (saving) { toast('请等待本轮计时结束','warn'); return; }
    if (!left(exam)) {
      if (!confirm('重新开始「'+exam.name+'」？本项计时将归零。')) return;
      exam.used=0;
    }
    pause();
    if (S.running) pauseTimer();
    if (saving || S.running) { toast('请等待本轮计时结束','warn');return; }
    running=exam;
    previous=performance.now();
    if (save()) {
      interval=setInterval(tickExam,250);
      if (S.opts.wake) requestWakeLock();
      if (S.opts.sound) { try { ac(); } catch {} }
    }
    renderList();
  }
  function showFull(exam) {
    if (running && exam!==running) pause();
    if (S.running) pauseTimer();
    fullscreen=exam;
    openFS();
  }
  function tap() {
    if (!fullscreen) return false;
    if (left(fullscreen)) toggle(fullscreen);
    else closeFS();
    return true;
  }
  function edit(exam) {
    if (exam && running===exam) pause();
    editing=exam;
    const mins=exam?exam.duration/60000:120;
    $('#examName').value=exam?.name||'';
    $('#examHours').value=Math.floor(mins/60);
    $('#examMinutes').value=mins%60;
    $('#examDelete').hidden=!exam;
    const title=exam?'编辑考试':'新建考试';
    $('#examModal .modal-top span').textContent=title;
    $('#examModal').setAttribute('aria-label',title);
    openModal('examModal');
  }
  $('#examNew').onclick=()=>edit(null);
  $('#examForm').onsubmit=e=>{
    e.preventDefault();
    const name=$('#examName').value.trim();
    const duration=(Number($('#examHours').value)*60+Number($('#examMinutes').value))*60000;
    if (!name || duration<60000 || duration>86400000) {
      toast('请填写名称，时长为 1 分钟至 24 小时','warn');return;
    }
    if (editing && duration<editing.used) { toast('时长不能短于已用时间','warn');return; }
    if (editing) Object.assign(editing,{name,duration});
    else exams.push({name,duration,used:0});
    save();closeModal('examModal');renderList();
  };
  $('#examDelete').onclick=()=>{
    if (!editing || !confirm('删除「'+editing.name+'」和它的进度？')) return;
    exams=exams.filter(e=>e!==editing);
    save();closeModal('examModal');renderList();
  };
  list.onclick=e=>{
    const button=e.target.closest('[data-exam-action]');
    if (!button) return;
    const exam=exams[button.closest('[data-exam]').dataset.exam];
    ({toggle,edit,full:showFull})[button.dataset.examAction](exam);
  };
  $('button',bar).onclick=pause;
  function handleKey(event) {
    if (!fullscreen && (fsActive || document.body.dataset.view!=='exams')) return false;
    if (event.target.closest('button,a')) return true;
    if (event.code==='Space') {
      event.preventDefault();
      if (!tap() && running) pause();
    } else if (event.key.toLowerCase()==='f') {
      if (fullscreen) closeFS();
      else if (running) showFull(running);
    }
    return true;
  }
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) pause(); });
  window.addEventListener('pagehide',pause);
  window.addEventListener('storage',event=>{
    if (event.key!==key && event.key!==null) return;
    if (running) stop();
    if (fullscreen) closeFS();
    if (editing) closeModal('examModal');
    exams=readLocal(key,[]);
    renderList();
  });
  renderList();
  return {get running(){return !!running;},pause,updateBar,renderFullscreen,leaveFullscreen,tap,handleKey};
})();
