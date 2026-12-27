/* One document and one timer. A URL names each destination, including the
   interruptions tab. Browser history never recreates the application. */
const routes = {
  home:'工作台', focus:'计时器', tasks:'任务清单', plan:'今日计划', exams:'考试模拟', stats:'数据统计',
  interruptions:'中断分析', records:'专注记录', settings:'偏好设置'
};
const routeScroll = new Map();
let currentRoute;
function navigate(key) {
  if (!Object.hasOwn(routes,key)) key = 'home';
  if (location.hash !== '#'+key) history.pushState(null,'','#'+key);
  showRoute(key);
}
function showRoute(key) {
  if (!Object.hasOwn(routes,key)) key = 'home';
  if (key === currentRoute) { window.scrollTo(0,0); return; }
  if (currentRoute) routeScroll.set(currentRoute, window.scrollY);
  const view = key === 'interruptions' ? 'stats' : key;
  document.body.dataset.view = view;
  $('#timerPanel').hidden = !['home','focus'].includes(view);
  $$('[data-page]').forEach(el => el.hidden = el.dataset.page!==view);
  $('#viewTitle').textContent = routes[view];
  for(const a of $$('[data-nav]')) {
    if (a.dataset.nav===(['exams','plan'].includes(view)?'tasks':view)) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  $('#taskTabs').hidden = !['tasks','plan','exams'].includes(view);
  if (view==='plan') planner.render();
  if (view==='exams') window.examTimer?.store.sync();
  window.examTimer?.updateBar();
  for (const a of $$('#analysisTabs a,#taskTabs a')) {
    const selected = a.hash==='#'+key;
    a.classList.toggle('active',selected);
    if (selected) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  $('#analysisFocus').hidden = key==='interruptions';
  $('#analysisQuit').hidden = key!=='interruptions';
  if (view==='stats') {
    if (key==='stats') focusReport.show();
    const heatmap = key==='stats' ? $('#hmCols') : $('#quitHmCols');
    heatmap.scrollLeft = heatmap.scrollWidth;
  }
  if (view==='home') paintDesk();
  render();
  if (currentRoute && !dialogs.length && !fsActive) $('#viewTitle').focus({preventScroll:true});
  currentRoute = key;
  window.scrollTo(0,routeScroll.get(key)||0);
}
history.scrollRestoration='manual';
window.addEventListener('hashchange', () => {
  if (fsActive) closeFS();
  for(const {el} of [...dialogs].reverse()) if (!el.dataset.locked) closeModal(el.id);
  showRoute(location.hash.slice(1));
});
document.addEventListener('click', e => {
  const target=e.target.closest('a[href^="#"]');
  if (!target || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.button!==0) return;
  e.preventDefault();
  if (target.hash==='#records' && target.classList.contains('more')) { showRecords(); return; }
  navigate(target.hash.slice(1));
});
function todayLabel() {
  const now = new Date();
  const el = $('#deskDate');
  el.dateTime=fmtDate(now);
  el.textContent=(now.getMonth()+1)+'月'+now.getDate()+'日  星期'+'日一二三四五六'[now.getDay()];
}
function dailyGoal() {
  const n=Number(localStorage.getItem('dlpromo_goal'));
  return Number.isInteger(n) && n>=1 && n<=99 ? n : 4;
}
function paintDesk() {
  todayLabel();
  const goal = dailyGoal(), days=STATS?.daily?.slice(-7)||[];
  const today = days.find(day=>day.date===$('#deskDate').dateTime);
  const earned = today ? today.count-today.abandons : 0;
  $('#deskMetric').textContent = metric==='actual'?'实际投入':'专注时长';
  $('#deskMinutes').textContent = today ? dayMinutes(today) : '—';
  $('#deskDone').textContent = today ? earned : '—';
  $('#todayTicket').hidden=!today?.count;
  $('#deskStreak').textContent = STATS?.current_streak ?? '—';
  $('#deskGoal').textContent = '/ '+goal;
  $('#goalNow').textContent = earned;
  $('#goalMax').textContent = goal;
  $('#goalSetting').textContent = goal+' 个番茄';
  $('#dailyProgress').max = goal;
  $('#dailyProgress').value = Math.min(earned,goal);
  $('.goal-note').classList.toggle('met',earned>=goal);
  const stage = earned>=goal ? 3 : earned>=goal/2 ? 2 : earned>0 ? 1 : 0;
  $('.garden').dataset.stage = stage;
  $('.garden').title = ['刚发芽','长出新叶','结出青果','番茄熟了'][stage]+' · 今日 '+earned+' / '+goal+' 个番茄';
  $('#deskTotal').textContent = days.length ? '共 '+days.reduce((n,d)=>n+dayMinutes(d),0)+' 分钟' : '暂无缓存';
  const max = Math.max(1,...days.map(dayMinutes));
  const chart = $('#deskChart');
  chart.innerHTML = days.map(day => {
    const value=dayMinutes(day);
    const label='周'+'日一二三四五六'[new Date(day.date+'T12:00:00').getDay()];
    const title=day.date+' · '+value+' 分钟';
    return '<button data-date="'+day.date+'" class="'+(day===today?'today':'')+'" title="'+title+'" aria-label="'+title+'">'
      +'<span class="bar-track"><span class="bar" style="--height:'+100*value/max+'%"><b>'+value+'</b></span></span>'
      +'<span>'+(day===today?'今天':label)+'</span></button>';
  }).join('');
  const active=taskView().filter(t=>taskState(t)==='active');
  const plan=planner.today();
  const planned=plan.filter(t=>t.completed_pomos<t.target_pomos);
  const rows=plan.length ? planned : active;
  $('#deskTaskTitle').textContent = plan.length ? '今日计划' : '任务清单';
  $('#deskPlanLink').textContent = plan.length ? '调整计划' : '安排今天';
  const all=$('.desk-tasks a.more:not(.exam-link)');
  all.href=plan.length?'#plan':'#tasks';
  all.firstChild.textContent=plan.length?('全部 '+plan.length+' 项'):'查看全部';
  $('#taskCount').hidden = !active.length;
  $('#taskCount').textContent = active.length;
  const list = $('#deskList');
  list.innerHTML = rows.slice(0,3).map(t=>{
    const name=escapeHtml(t.name);
    return '<div class="desk-task" data-task="'+name+'"><button class="use-task" title="选择任务 · '+name+'">'
      +'<span class="progress-dot" style="--done:'+100*t.completed_pomos/t.target_pomos+'%"></span><span class="truncate">'+name+'</span></button>'
      +'<span class="desk-progress">'+t.completed_pomos+' / '+t.target_pomos+' <img src="/static/mark.svg" alt="个番茄" width="16" height="16"></span>'
      +'<button class="icon-btn quick-start" title="直接开始" aria-label="开始专注 · '+name+'">'+icon('play')+'</button></div>';
  }).join('') || '<div class="desk-empty"><img src="/static/still-life.svg" width="146" height="82" alt="">'
    +'<strong>'+(plan.length?'今天安排的番茄都完成了':taskView().some(t=>t.target_pomos)?'已完成所有任务目标':'还没有进行中的任务')+'</strong></div>';
  const recent = readLocal('pomo_recs',[]).slice(0,3);
  $('#recentPanel').hidden = !recent.length;
  $('#recentList').innerHTML = recent.map(r=>'<button class="recent-row" data-day="'+r.end_at.slice(0,10)+'">'
    +'<span class="bd bd-'+r.kind+'">'+KIND_CN[r.kind]+'</span><strong class="truncate">'+escapeHtml(r.task || '未命名专注')+'</strong>'
    +'<span>'+(r.end_at.startsWith(fmtDate(new Date())) ? '今天' : r.end_at.slice(5,10))+' '+r.end_at.slice(11,16)+'</span>'
    +'<b>'+(metric==='actual' ? r.actual_minutes : r.kind==='abandon'?0:r.planned_minutes)+' 分钟</b>'+icon('next')+'</button>').join('');
}
$('#deskChart').onclick = e => {
  const date=e.target.closest('[data-date]')?.dataset.date;
  if (date) openDay(date);
};
$('#recentList').onclick = e => {
  const date=e.target.closest('[data-day]')?.dataset.day;
  if (date) openDay(date);
};
$('#deskList').onclick=e=>{
  const b=e.target.closest('button');
  if (!b) return;
  chooseTask(b.closest('[data-task]').dataset.task,b.classList.contains('quick-start'));
};
$('#goalForm').onsubmit=e=>{
  e.preventDefault();
  if (!$('#dailyTarget').reportValidity()) return;
  localStorage.setItem('dlpromo_goal',$('#dailyTarget').value);
  closeModal('goalModal');
  paintDesk();
  toast('已更新每日目标');
};
$('#taskInput').oninput=e=>localStorage.setItem('dlpromo_draft',e.target.value);
$('#taskInput').onkeydown=e=>{
  if (e.isComposing || e.key!=='Enter' || S.startedAt) return;
  e.preventDefault();
  $('#taskInput').blur();
  startTimer();
};
$('#miniToggle').onclick = () => S.running ? pauseTimer() : startTimer();
$('#syncOpen').onclick=()=>{
  navigate('settings');
  $('#syncSettings').scrollIntoView({block:'center'});
  $('#btnSync').focus({preventScroll:true});
};
$('#logoutForm')?.addEventListener('submit',event=>{
  window.examTimer?.pause();
  const count=readLocal(PENDING_KEY,[]).length+readLocal(AUX_QUEUE_KEY,[]).length+(window.examTimer?.store.pending || 0);
  const warning=(S.startedAt?'当前计时将丢失。':'')+(count?'还有 '+count+' 项未同步。':'');
  if (!confirm(warning+'注销会清除本机的缓存和未同步数据，确定继续？')) event.preventDefault();
  else exiting=true;
});
document.addEventListener('deskupdate',paintDesk);
window.addEventListener('storage',e=>{
  if (e.key === 'dlpromo_goal' || e.key === 'pomo_recs') paintDesk();
});
setInterval(()=>{
  if (document.hidden) return;
  scenery.refresh();
  if($('#deskDate').dateTime!==fmtDate(new Date())) {
    todayLabel(); refreshAll();
  }
},30000);

// The command launcher is also the task picker, with one keyboard model.
let commands=[], selected=0, tasksOnly=false;
const actions = {
  calendar:()=>openCalendar(),
  new:()=>editGoal(),
  goal:()=>{ $('#dailyTarget').value=dailyGoal(); openModal('goalModal'); },
  scene:()=>openModal('sceneModal'),
  plan:()=>planner.open(),
  duration:()=>$('#btnCustom').click(),
  commands:()=>openCommands(),
  ambience:()=>openModal('soundModal')
};
document.addEventListener('click',e=>{
  const control=e.target.closest('[data-action]');
  if (control) actions[control.dataset.action]?.();
});
function openCommands(taskPicker=false) {
  tasksOnly=taskPicker;
  $('#commandTitle').textContent = tasksOnly?'选择任务':'快速切换';
  $('#commandModal').setAttribute('aria-label',$('#commandTitle').textContent);
  $('#commandInput').placeholder=tasksOnly?'查找任务或输入新任务':'搜索页面、操作或任务';
  $('#commandInput').value='';
  renderCommands();
  openModal('commandModal');
}
function renderCommands() {
  const search = $('#commandInput').value.trim().toLowerCase();
  const rows=[];
  if (!tasksOnly) {
    for (const [key,name] of Object.entries(routes)) {
      rows.push({name,icon:key==='interruptions'?'stats':key==='exams'?'clock':key,run:()=>navigate(key)});
    }
    rows.push(
      {name:S.running?'暂停计时':S.startedAt?'继续计时':'开始计时',icon:S.running?'pause':'play',hint:'空格',run:()=>S.running?pauseTimer():startTimer()},
      {name:'沉浸全屏',icon:'full',hint:'F',run:openFS},
      {name:'专注日历',icon:'calendar',run:actions.calendar},
      {name:'补记专注',icon:'pencil',run:()=>openEdit()},
      {name:'搜索专注记录',icon:'search',run:()=>{ navigate('records'); $('#recordSearch').focus(); }},
      {name:'加入今日计划',icon:'plan',run:actions.plan},
      {name:'每日目标',icon:'target',run:actions.goal},
      {name:'切换计时风景',icon:'hills',run:actions.scene},
      {name:'本机备份与恢复',icon:'settings',run:()=>$('#deviceBackup').click()},
      {name:'环境音',icon:'wave',run:actions.ambience}
    );
    if (S.startedAt) rows.push({name:'结束计时',icon:'stop',hint:'E',run:endSession});
    else {
      for (const [mode,name] of Object.entries(MODES)) rows.push({
        name:mode==='focus'?'番茄专注':mode==='interval'?'间歇计时':name,icon:timing.isBreak(mode)?'cup':'clock',
        run:()=>{switchMode(mode);navigate('focus');}
      });
      rows.push({name:'调整计时设置',icon:'tune',run:actions.duration});
    }
    if (S.mode==='countup' && S.running) rows.push({name:'记录分段',icon:'flag',hint:'L',run:timerTools.lap});
    if (focusInProgress()) rows.push({name:S.mode==='focus'?'本轮随手记与加时':'本轮随手记',icon:'note',hint:'N',run:openNote});
  }
  if (!S.startedAt) {
    const plan = planner.today();
    const names = new Set(plan.map(t=>t.name));
    for(const t of [...plan,...taskView().filter(t=>!names.has(t.name))]) {
      rows.push({name:t.name,icon:'tasks',hint:(names.has(t.name)?'今日 ':'')+taskProgress(t),run:()=>{
        if(!['home','focus'].includes(currentRoute)) navigate('focus');
        chooseTask(t.name);
      }});
    }
  }
  rows.push({name:'添加任务',icon:'add',run:actions.new});
  if (tasksOnly && $('#taskInput').value) rows.push({name:'清除当前选择',icon:'close',run:()=>chooseTask('')});
  commands=rows.filter(row=>row.name.toLowerCase().includes(search)).slice(0,40);
  if(tasksOnly && search && !commands.some(c=>c.name.toLowerCase()===search)) {
    const name=$('#commandInput').value.trim().slice(0,200);
    commands.push({name:'使用「'+name+'」',icon:'pencil',run:()=>chooseTask(name)});
  }
  $('#commandList').innerHTML=commands.map((c,i)=>'<button data-command="'+i+'">'+icon(c.icon)
    +'<span class="truncate">'+escapeHtml(c.name)+'</span>'+(c.hint?'<small>'+escapeHtml(c.hint)+'</small>':'')+'</button>').join('') ||
    '<div class="empty">没有匹配的页面或任务</div>';
  selected=0;
  highlightCommand();
}
function highlightCommand() {
  const buttons=$$('#commandList button');
  buttons.forEach((b,i)=>b.classList.toggle('picked',i===selected));
  buttons[selected]?.scrollIntoView({block:'nearest'});
}
function runCommand(index) {
  const command=commands[index];
  if (!command) return;
  closeModal('commandModal');
  command.run();
}
$('#commandInput').oninput=renderCommands;
$('#commandList').onclick=e=>{
  const entry=e.target.closest('[data-command]');
  if(entry) runCommand(+entry.dataset.command);
};
$('#commandInput').onkeydown=e=>{
  if (e.isComposing || !commands.length) return;
  if (e.key==='Enter') { e.preventDefault(); runCommand(selected); }
  else if (e.key==='ArrowDown' || e.key==='ArrowUp') {
    e.preventDefault();
    selected=(selected+(e.key==='ArrowDown'?1:-1)+commands.length)%commands.length;
    highlightCommand();
  }
};
document.addEventListener('keydown', e=>{
  if (e.isComposing || e.repeat || exiting || dialogs.length || fsActive) return;
  if ((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='k') { e.preventDefault(); openCommands(); }
});
$('#commandOpen').onclick=()=>openCommands();
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#commandOpen kbd').textContent='⌘ K';
$('#taskPick').onclick=()=>openCommands(true);

// Local, user-initiated ambience. No microphone, downloads, or background tracks.
let ambience=null;
const soundNames={sea:'海浪',rain:'细雨',brown:'棕噪声'};
function showSound() {
  const label=ambience ? soundNames[ambience.kind] : '关闭';
  $('#soundStatus').textContent=ambience?'正在播放 · '+label:'环境音已关闭';
  $('#ambienceLabel').textContent=label;
  $('#soundStop').disabled=!ambience;
  $('#ambienceOpen').classList.toggle('playing',!!ambience);
  $('#ambienceOpen').title='环境音 · '+label;
  for(const b of $$('#soundChoices button')) b.setAttribute('aria-pressed',String(ambience?.kind===b.dataset.sound));
}
function stopAmbience() {
  if (ambience) {
    const {gain,source,mod}=ambience;
    gain.gain.setTargetAtTime(0,AC.currentTime,.04);
    source.stop(AC.currentTime+.22);
    mod?.stop(AC.currentTime+.22);
    ambience=null;
  }
  showSound();
}
function createAmbienceBuffer(ctx,kind,random=Math.random) {
  const rain=kind==='rain', sea=kind==='sea';
  const buffer=ctx.createBuffer(2,Math.round(ctx.sampleRate*6),ctx.sampleRate);
  const fade=Math.min(buffer.length-1,Math.max(2,Math.round(ctx.sampleRate*.12)));
  for (let k=0;k<2;k++) {
    const channel=buffer.getChannelData(k);
    let last=0;
    const sample=()=>{
      const white=random()*2-1;
      last=(last+.02*white)/1.02;
      return rain ? white*.24+last : last*2.8+(sea?white*.09:0);
    };
    for(let i=0;i<channel.length;i++) channel[i]=sample();
    // Continue the same noise/filter state past the end, and crossfade that
    // continuation into the head. The loop wrap is now an ordinary sample
    // transition instead of a reset of the brown-noise state every six seconds.
    for(let i=0;i<fade;i++){
      const mix=.5-.5*Math.cos(Math.PI*i/(fade-1));
      channel[i]=sample()*(1-mix)+channel[i]*mix;
    }
  }
  return buffer;
}
function playAmbience(kind) {
  if (ambience?.kind===kind) { stopAmbience(); return; }
  stopAmbience();
  try {
    const ctx=ac(),source=ctx.createBufferSource(), gain=ctx.createGain();
    const rain=kind==='rain', sea=kind==='sea';
    source.buffer=createAmbienceBuffer(ctx,kind);
    source.loop=true;
    const filter=ctx.createBiquadFilter();
    filter.type='lowpass';
    filter.frequency.value=rain ? 4800 : sea ? 1700 : 430;
    const swell=ctx.createGain();
    source.connect(filter).connect(swell).connect(gain).connect(ctx.destination);
    let mod;
    if (sea) {
      mod=ctx.createOscillator();
      const depth=ctx.createGain();
      mod.frequency.value=.102;
      depth.gain.value=.36;
      swell.gain.value=.59;
      mod.connect(depth).connect(swell.gain);
      mod.start();
    }
    gain.gain.value=0;
    ambience={kind,source,gain,mod};
    setVolume();
    source.start();
    showSound();
  } catch {
    stopAmbience();
    toast('当前浏览器无法播放环境音','warn');
  }
}
function setVolume() {
  const volume=Number($('#soundVolume').value);
  $('#volumeValue').textContent=volume+'%';
  localStorage.setItem('dlpromo_volume',String(volume));
  if (ambience) ambience.gain.gain.setTargetAtTime(volume*.005,AC.currentTime,.05);
}
$('#soundVolume').value=localStorage.getItem('dlpromo_volume')??'30';
$('#soundVolume').oninput=setVolume;
$('#soundStop').onclick=stopAmbience;
$('#ambienceOpen').onclick=actions.ambience;
$$('#soundChoices button').forEach(b=>b.onclick=()=>playAmbience(b.dataset.sound));
setVolume();
showSound();
if (!S.startedAt) $('#taskInput').value=localStorage.getItem('dlpromo_draft') || '';
showRoute(location.hash.slice(1));
paintDesk();

// Calendar dates are local civil dates. Noon avoids changes of day near DST.
let calendarMonth;
function openCalendar() {
  const latest = STATS?.daily?.at(-1)?.date || fmtDate(new Date());
  calendarMonth = latest.slice(0,7);
  paintCalendar();
  openModal('calendarModal');
}
function moveMonth(step) {
  const d = new Date(calendarMonth+'-01T12:00:00');
  d.setMonth(d.getMonth()+step);
  calendarMonth = fmtDate(d).slice(0,7);
  paintCalendar();
}
function paintCalendar() {
  const days=STATS?.daily||[];
  const first=days[0]?.date.slice(0,7), last=days.at(-1)?.date.slice(0,7);
  const month = calendarMonth;
  const cursor = new Date(month+'-01T12:00:00');
  const offset = (cursor.getDay()+6)%7;
  const today=fmtDate(new Date());
  const rows=days.filter(d=>d.date.startsWith(month));
  const byDate=new Map(rows.map(d=>[d.date,d]));
  const total=rows.reduce((sum,d)=>sum+dayMinutes(d),0);
  const count=rows.filter(d=>dayMinutes(d)>0).length;
  const earned=rows.reduce((sum,d)=>sum+d.count-d.abandons,0);
  $('#monthName').textContent=cursor.getFullYear()+' 年 '+(cursor.getMonth()+1)+' 月';
  $('#monthBack').disabled=!first || first>=month;
  $('#monthNext').disabled=!last || last<=month;
  $('#monthToday').disabled=today.slice(0,7)===month || today.slice(0,7)!==last;
  $('#monthSummary').innerHTML=rows.length ? '<span><b>'+total+'</b> 分钟</span><span><b>'+count+'</b> 天专注</span><span><b>'+earned+'</b> 个番茄</span>' : '暂无数据';
  const note = metric==='actual'?'实际投入':'计划入账';
  $('#monthNote').textContent=days.length
    ? note+'（分钟） · 点击日期查看明细。'+(first===month || last!==today.slice(0,7) ? '数据范围 '+days[0].date+' 至 '+days.at(-1).date+'。':'')
    : '联网后可查看最近 365 天的记录。';
  const cells = [];
  for (let n=1; fmtDate(cursor).startsWith(month); n++,cursor.setDate(n)) {
    const date = fmtDate(cursor), day = byDate.get(date);
    const button=document.createElement('button');
    button.disabled=!day;
    button.dataset.date=date;
    button.dataset.l=level(dayMinutes(day));
    if (n===1) button.style.gridColumnStart=offset+1;
    if (date===today) button.setAttribute('aria-current','date');
    const min=dayMinutes(day);
    button.innerHTML='<span>'+n+'</span><small>'+(day && (day.count || min) ? min : '')+'</small>';
    button.setAttribute('aria-label',date+(day?' · '+min+' 分钟 · '+day.count+' 条记录':' · 暂无数据'));
    cells.push(button);
  }
  $('#monthDays').replaceChildren(...cells);
}
$('#monthBack').onclick=()=>moveMonth(-1);
$('#monthNext').onclick=()=>moveMonth(1);
$('#monthToday').onclick=openCalendar;
$('#monthDays').onclick=e=>{
  const button=e.target.closest('button[data-date]');
  if (button && !button.disabled) openDay(button.dataset.date);
};
$('#monthDays').onkeydown=e=>{
  const move={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];
  if (!move) return;
  const buttons=$$('#monthDays button');
  e.preventDefault();
  buttons[buttons.indexOf(e.target)+move]?.focus();
};
$('#dayRecords').onclick=e=>{
  const date=e.currentTarget.dataset.date;
  closeModal('dayModal');
  closeModal('calendarModal');
  showRecords({date});
};
