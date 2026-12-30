// 从已用时间推导刚跨过的节点，暂停或刷新不会让同一提醒重响。
function examMilestones(text, duration) {
  if (!text.trim()) return [];
  const parts=text.trim().split(/[\s,，、]+/).filter(Boolean);
  if (!parts.length || parts.some(v=>!/^[0-9]{1,4}$/.test(v) || Number(v)<1 || Number(v)*60000>=duration)) return null;
  const values=[...new Set(parts.map(Number))];
  return values.length>8 ? null : values.sort((a,b)=>b-a);
}
function crossedMilestone(exam, before) {
  return (exam.alerts || []).filter(m=>before>m*60000 && exam.duration-exam.used<=m*60000).at(-1);
}

// A snapshot stores time already used, never a deadline that ticks while closed.
window.examTimer = (() => {
  const store=createExamStore(acceptUpdates);
  let exams=store.visible(), running=null, fullscreen=null, editing=null;
  let previous=0, interval=null, lastSaved=0;
  const left = exam => Math.max(0,Math.ceil((exam.duration-exam.used)/1000));
  const clock = n => pad(Math.floor(n/3600))+':'+pad(Math.floor(n/60)%60)+':'+pad(n%60);
  const list=$('#examList'), bar=$('#examBar');
  function acceptUpdates(next) {
    const byId=new Map(exams.map(e=>[e.id,e]));
    let changed=next.length!==exams.length;
    const updated=next.map(row=>{
      const existing=byId.get(row.id);
      if (!existing) { changed=true;return row; }
      if (running===existing && existing.generation===row.generation) {
        // The server may be acknowledging a checkpoint from a second ago.
        if (row.used<=existing.used && row.duration>=existing.used) row.used=existing.used;
      }
      if (sameExam(existing,row)) return existing;
      changed=true;
      if (existing===running) { stop();toast('考试在其他设备有更新，本机已暂停','warn'); }
      if (existing===editing && $('#examModal').classList.contains('open')) {
        editing=null;
        closeModal('examModal');
        toast('考试有新进度，请核对后再编辑','warn');
      }
      return Object.assign(existing,row);
    });
    if (!changed) return;
    exams=updated;
    if (running && !exams.includes(running)) stop();
    if (fullscreen && !exams.includes(fullscreen)) closeFS();
    if (editing && !exams.includes(editing)) { editing=null;closeModal('examModal'); }
    renderList();
  }
  function save(exam,options) {
    try {
      if (!store.save(exam,options)) { stop();return false; }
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
      const marks=exam.alerts.map(m=>'<i style="left:'+(100-100*m/mins)+'%" title="剩余 '+m+' 分钟提醒"></i>').join('');
      return '<article class="exam-item'+(active?' active':'')+'" data-exam="'+i+'">'
        +'<div class="exam-title"><h3>'+escapeHtml(exam.name)+'</h3><button class="icon-btn" data-exam-action="edit" aria-label="编辑考试">'+icon('pencil')+'</button></div>'
        +'<span class="muted">'+status+' · '+duration+'</span>'
        +'<div class="exam-time" role="timer">'+clock(n)+'</div>'
        +'<div class="exam-track"><progress max="'+exam.duration+'" value="'+exam.used+'" aria-label="考试进度"></progress>'+marks+'</div>'
        +(marks?'<span class="exam-alerts">剩余 '+exam.alerts.join('、')+' 分钟提醒</span>':'')
        +'<div class="exam-buttons"><button class="btn primary" data-exam-action="toggle">'+icon(active?'pause':n?'play':'refresh')+label+'</button>'
        +(n?'<button class="icon-btn" data-exam-action="full" aria-label="考试全屏">'+icon('full')+'</button>':'')+'</div></article>';
    }).join('') || '<div class="empty"><img width="240" height="136" alt="" src="/static/exam.svg"><p>新建第一场考试，默认时长 2 小时</p></div>';
    updateBar();
    renderFullscreen();
  }
  function advance() {
    if (!running) return;
    const now=Math.floor(performance.now());
    const before=running.duration-running.used;
    running.used=Math.min(running.duration,running.used+now-previous);
    previous=now;
    if (!left(running)) {
      const exam=running,name=exam.name;
      stop();save(exam);renderList();
      playWhistle();notify('考试结束',name);toast('考试时间到 · '+name);
    } else {
      const alert=crossedMilestone(running,before);
      if (alert) {
        const message=running.name+' · 还剩 '+alert+' 分钟';
        if (S.opts.sound) { beep(660,.38,0,'sine',.12);beep(880,.44,.13,'sine',.09); }
        toast(message);
        notify('考试提醒',message);
        if (!save(running)) renderList();
      }
    }
  }
  function tickExam() {
    const before=running && left(running);
    advance();
    if (!running) return;
    if (performance.now()-lastSaved>=1000 && !save(running,{checkpoint:true})) { renderList();return; }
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
    if (running) { const exam=running;stop();save(exam);renderList(); }
  }
  function toggle(exam) {
    if (running===exam) { pause(); return; }
    if (saving) { toast('请等待本轮计时结束','warn'); return; }
    if (!left(exam)) {
      if (!confirm('重新开始「'+exam.name+'」？本项计时将归零。')) return;
      const reset={...exam,used:0,generation:newSessionId()};
      if (!save(reset)) return;
      Object.assign(exam,reset);
    }
    pause();
    if (S.running) pauseTimer();
    if (saving || S.running) { toast('请等待本轮计时结束','warn');return; }
    running=exam;
    previous=Math.floor(performance.now());
    if (save(exam)) {
      interval=setInterval(tickExam,250);
      syncWakeLock();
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
    $('#examReminders').value=exam?.alerts.join('，') || '';
    $('#examEditTools').hidden=!exam;
    $('#examReset').hidden=!exam?.used;
    $('#examDelete').hidden=!exam;
    selectDuration();
    const title=exam?'编辑考试':'新建考试';
    $('#examModal .modal-top span').textContent=title;
    $('#examModal').setAttribute('aria-label',title);
    openModal('examModal');
  }
  function selectDuration() {
    const mins=Number($('#examHours').value)*60+Number($('#examMinutes').value);
    for (const b of $$('#examDurations button')) {
      const active=Number(b.dataset.minutes)===mins;
      b.classList.toggle('active',active);
      b.setAttribute('aria-pressed',String(active));
    }
  }
  $('#examHours').oninput=$('#examMinutes').oninput=selectDuration;
  for (const b of $$('#examDurations button')) b.onclick=()=>{
    const mins=Number(b.dataset.minutes);
    $('#examHours').value=Math.floor(mins/60);
    $('#examMinutes').value=mins%60;
    selectDuration();
  };
  $('#examNew').onclick=()=>edit(null);
  $('#examForm').onsubmit=e=>{
    e.preventDefault();
    const name=$('#examName').value.trim();
    const duration=(Number($('#examHours').value)*60+Number($('#examMinutes').value))*60000;
    if (!name || duration<60000 || duration>86400000) {
      toast('请填写名称，时长为 1 分钟至 24 小时','warn');return;
    }
    if (editing && duration<editing.used) { toast('时长不能短于已用时间','warn');return; }
    const alerts=examMilestones($('#examReminders').value,duration);
    if (!alerts) {
      toast('最多设 8 个提醒，分钟数须为小于考试时长的正整数','warn');
      $('#examReminders').focus();return;
    }
    const data={name,duration,alerts,used:editing?.used || 0};
    const exam=editing ? {...editing,...data} : newExam(data);
    const index=editing?exams.indexOf(editing):exams.length;
    if (!save(exam)) return;
    exams[index]=exam;
    closeModal('examModal');renderList();
  };
  $('#examCopy').onclick=()=>{
    const source=$('#examName').value;
    editing=null;
    $('#examName').value=source.slice(0,95).replace(/[\ud800-\udbff]$/,'')+' · 副本';
    $('#examEditTools').hidden=$('#examDelete').hidden=true;
    $('#examModal .modal-top span').textContent='复制为新考试';
    $('#examModal').setAttribute('aria-label','复制为新考试');
    $('#examName').select();
  };
  $('#examReset').onclick=()=>{
    if (!editing || !confirm('将「'+editing.name+'」的已用时间归零？')) return;
    const reset={...editing,used:0,generation:newSessionId()};
    if (!save(reset)) return;
    Object.assign(editing,reset);
    $('#examReset').hidden=true;
    renderList();toast('考试进度已归零');
  };
  $('#examDelete').onclick=()=>{
    if (!editing || !confirm((globalThis.dlAndroid?.local?'从本机':'从所有设备')+'删除「'+editing.name+'」和它的进度？')) return;
    if (!save(editing,{remove:true})) return;
    exams=exams.filter(e=>e!==editing);
    closeModal('examModal');renderList();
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
  $('#examSync').onclick=async()=>{
    if (running) { advance(); if (running) save(running); }
    await store.sync();
    const message=globalThis.dlAndroid?.local ? (store.error || (store.pending?'正在保存考试进度':'考试已存本机')) :
      authExpired ? '请先登录' : offline ? '当前离线，联网后自动同步' :
      store.error || (store.pending?'进度已保存在本机，正在等待同步':'考试已同步');
    toast(message,authExpired || offline || store.error || store.pending ? 'warn':'ok');
  };
  setInterval(()=>{
    if (!document.hidden && !running && document.body.dataset.view==='exams' && !store.syncing && !dialogs.length)
      store.sync();
  },30000);
  renderList();
  return {store,get running(){return !!running;},pause,updateBar,renderFullscreen,leaveFullscreen,tap,handleKey};
})();
