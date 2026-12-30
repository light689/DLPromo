/* ============================================================
   DLPromo · ТОМАТО-ЧАСЫ — 交互脚本
   ============================================================ */

// ---- 工具 ----
const $ = (s, p=document) => p.querySelector(s);
const $$ = (s, p=document) => [...p.querySelectorAll(s)];
const pad = n => String(n).padStart(2,'0');
const KIND_CN = { done:'完成', skip:'跳过', abandon:'放弃' };
const escChar = c => '&#' + c.charCodeAt(0) + ';';
const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, escChar);
function icon(name) {
  return '<svg class="ico" aria-hidden="true"><use href="#i-'+name+'"/></svg>';
}

function fmtDate(d) {
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
}
function fmtDT(d) {
  return fmtDate(d)+' '+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
}
function fmtHM(m) {
  const h = Math.floor(m/60), n = Math.round((m%60)*10)/10;
  return h>0 ? h+'h'+(n ? n+'m' : '') : n+'m';
}
function level(min) {
  if (min<=0) return 0; if (min<25) return 1; if (min<50) return 2;
  if (min<100) return 3; if (min<200) return 4; return 5;
}

// ---- 状态 ----
const DEFAULTS = {
  durations: { focus:25, short:5, long:15 },
  opts: { autoShort:false, autoFocus:false, sound:true, notify:false, longEvery:4, requireReason:true, wake:true, pauseHidden:true }
};
let S = null;              // 计时器状态
let STATS = null;          // 统计缓存
let authExpired = false;
let PENDING = null;        // 待结算信息
let offline = false;       // 在线状态
let visibilityHidden = false;
let saving = false;        // 防止重复提交
const TIMER_KEY = 'tomato_timer';
const PENDING_KEY = 'pomo_pending';
let flushing = null;
function newSessionId() {
  return globalThis.crypto?.randomUUID?.() ||
    Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
}


function initState() {
  const saved = readLocal('tomato_settings', {});
  const dur = Object.assign({}, DEFAULTS.durations, saved.durations);
  const opts = Object.assign({}, DEFAULTS.opts, saved.opts);
  for (const [key,max] of Object.entries({focus:600,short:120,long:180})) {
    if (!Number.isInteger(dur[key]) || dur[key]<1 || dur[key]>max) dur[key]=DEFAULTS.durations[key];
  }
  if (!Number.isInteger(opts.longEvery) || opts.longEvery<1 || opts.longEvery>12) opts.longEvery=4;
  const mode=timing.standalone(saved.mode)?saved.mode:'focus';
  const timers=timing.settings(saved.timers);
  const total=timing.duration(mode,dur,timers);
  S = {
    mode, timers,
    running: false,
    total, remain:total,
    counted:0, laps:[], stoppedAt:0,
    endAt: 0,
    tickId: null,
    startedAt: null,
    acc: 0,               // 已累计的运行秒数（排除暂停）
    sessionId: null,
    note: '',
    segStart: null,       // 当前运行段的开始时间
    round: Number.isSafeInteger(saved.round) && saved.round>=0 ? saved.round : 0,
    durations: dur,
    opts: opts,
  };
}
initState();

// ---- 持久化 ----
function saveSettings() {
  try {
    localStorage.setItem('tomato_settings', JSON.stringify({
      durations: S.durations, opts: S.opts, round: S.round,
      mode:timing.standalone(S.mode)?S.mode:'focus', timers:S.timers
    }));
  } catch (_) { toast('设置未能保存，请检查本机存储空间','err'); }
  globalThis.dlAndroid?.update?.();
}

// 只有持有当前轮次的页面可以更新或清理计时快照。离开时释放，重载可直接恢复。
const TIMER_OWNER = newSessionId();

function timerConflict(snap) {
  return !!snap?.startedAt && ((snap.owner && snap.owner!==TIMER_OWNER)
    || (snap.sessionId && snap.sessionId!==S.sessionId));
}

function clearTimerState(sessionId) {
  if (!sessionId) return;
  const snap=readLocal(TIMER_KEY,null);
  if (snap?.sessionId && snap.sessionId!==sessionId) return;
  if (snap?.owner && snap.owner!==TIMER_OWNER) return;
  localStorage.removeItem(TIMER_KEY);
}

function saveTimerState(release=false) {
  if (!S.startedAt || !S.sessionId) return true;
  if (timerConflict(readLocal(TIMER_KEY,null))) return false;
  try {
    localStorage.setItem(TIMER_KEY, JSON.stringify({
      owner:release ? null : TIMER_OWNER, mode:S.mode, total:S.total,
      timers:S.timers, laps:S.laps, stoppedAt:S.stoppedAt,
      remain:S.remain, running:S.running, endAt:S.endAt, acc:S.acc, segStart:S.segStart,
      sessionId:S.sessionId, startedAt:S.startedAt.getTime(), note:S.note || '',
      round:S.round, task:$('#taskInput').value,
    }));
    return true;
  } catch (_) {
    toast('计时进度未保存，请检查本机存储空间','err');
    return false;
  }
}

function showOtherTimer(snap) {
  const bar=$('#otherTimer');
  bar.hidden=!snap?.startedAt;
  if (!bar.hidden) {
    $('span',bar).textContent=(snap.owner?'其他页面有一轮':'有一轮')+'未结束的'+(MODES[snap.mode] || '专注')+'。恢复后由本页计时。';
  }
}

function syncTimerTab() {
  const snap=readLocal(TIMER_KEY,null);
  if (S.startedAt && (!snap || timerConflict(snap))) {
    for (const id of ['noteModal','endModal','abandonModal','resumeModal','backModal','lapModal','timerResult']) closeModal(id);
    quitThisHide=false;
    if (fsActive) closeFS();
    S.mode='focus';
    // 另一标签页刚接管计时，不能清掉它的新快照。
    S.sessionId=null;
    resetTimer();
  }
  showOtherTimer(timerConflict(snap)?snap:null);
}

function maybeResume(takeOver=false) {
  const snap=readLocal(TIMER_KEY,null);
  if (!snap?.startedAt || S.startedAt) return;
  if (snap.owner && snap.owner!==TIMER_OWNER && !takeOver) {
    showOtherTimer(snap);
    return;
  }
  if (takeOver) {
    try {
      snap.owner=TIMER_OWNER;
      localStorage.setItem(TIMER_KEY,JSON.stringify(snap));
    } catch (_) { toast('无法恢复，请检查本机存储空间','err');return; }
    showOtherTimer(null);
  }
  S.mode = typeof snap.mode==='string' && Object.hasOwn(MODES,snap.mode)?snap.mode:'focus';
  if (timing.standalone(S.mode)) S.timers=timing.settings(snap.timers);
  S.sessionId = snap.sessionId || newSessionId();
  S.round = Number.isSafeInteger(snap.round) && snap.round>=0 ? snap.round : 0;
  const settled = readLocal(PENDING_KEY, []).find(record => record.session_id === S.sessionId);
  if (settled) { afterRecord(settled.kind); return; }
  S.total = timing.duration(S.mode,S.durations,S.timers);
  // 番茄可能单轮加过时。独立计时则从该轮冻结的设置重建。
  if (!timing.standalone(S.mode) && Number.isInteger(snap.total) && snap.total>=60 && snap.total<=36000)
    S.total=snap.total;
  S.remain = Number.isFinite(snap.remain) ? Math.max(0,Math.min(snap.remain,S.total)) : S.total;
  S.acc = Number.isFinite(snap.acc) ? Math.max(0,Math.min(snap.acc,S.total || Number.MAX_SAFE_INTEGER/1000)) : 0;
  S.startedAt = new Date(snap.startedAt);
  if (!Number.isFinite(S.startedAt.getTime())) S.startedAt=new Date();
  const now=Date.now();
  S.endAt = Number.isFinite(snap.endAt)?snap.endAt:0;
  S.stoppedAt = !snap.running && Number.isFinite(snap.stoppedAt)?snap.stoppedAt:now;
  S.note = typeof snap.note==='string'?snap.note.slice(0,500):'';
  $('#taskInput').value = typeof snap.task==='string'?snap.task.slice(0,200):'';
  if (S.mode==='countup') {
    S.endAt=0;
    if (snap.running && Number.isFinite(snap.segStart))
      S.acc=(Math.round(S.acc*1000)+Math.max(0,now-snap.segStart))/1000;
    S.counted=Math.floor(S.acc);
    S.laps=timing.restoreLaps(snap.laps,Math.round(S.acc*1000));
  } else if (snap.running && S.endAt) {
    // 旧快照未保存 segStart，可从运行段截止时间与剩余秒数推导。
    const segStart = Number.isFinite(snap.segStart)?snap.segStart:S.endAt-S.remain*1000;
    S.acc = Math.min(S.total,(Math.round(S.acc*1000)+Math.max(0,Math.min(now,S.endAt)-segStart))/1000);
    S.remain = Math.max(0, Math.ceil((S.endAt-now)/1000));
    if (!S.remain) S.stoppedAt=S.endAt;
  }
  if (snap.acc == null && S.total) S.acc=Math.max(0,S.total-S.remain);
  if (S.remain>0) S.remain=Math.ceil((S.total*1000-Math.round(S.acc*1000))/1000);
  if (S.total && !S.remain) S.acc=S.total;
  saveSettings();
  saveTimerState();
  if (S.total && S.remain<=0) {
    if (timing.standalone(S.mode)) { render(); timerTools.result(); }
    else if (S.mode==='focus') { S.running=false; render(); autoSettleDone(); }
    else { S.mode='focus'; resetTimer(); }
    return;
  }
  // Android has only one activity. Reclaim a running background timer after
  // process eviction without waiting for the old tab owner to release it.
  if (globalThis.dlAndroid && snap.running && (!S.opts.pauseHidden || S.mode==='countdown' || timing.isBreak(S.mode))) {
    startTimer();
    return;
  }
  render();
  $('#resumeInfo').innerHTML='模式 <b>'+MODES[S.mode]+'</b> · <b>'+clockProgress()+'</b>'
    + (S.laps?.length?' · 已记录 '+S.laps.length+' 个分段':'')
    + (snap.task?' · 任务 <b>'+escapeHtml(snap.task)+'</b>':'') + (S.note?' · 有随手记':'');
  openModal('resumeModal');
}

$('#takeTimer').onclick=()=>{
  if (!readLocal(TIMER_KEY,null)) { showOtherTimer(null);return; }
  maybeResume(true);
};
window.addEventListener('storage',e=>{
  if (e.key===TIMER_KEY) syncTimerTab();
  if (e.key==='tomato_settings' && !S.startedAt) {
    const saved=readLocal('tomato_settings',{});
    if (Number.isSafeInteger(saved.round) && saved.round>=0) { S.round=saved.round; render(); }
  }
  if (e.key===null) {
    // 其他页面注销并清理了站点数据，不能再写回这个页面保留的快照。
    exiting=true;
    S.running=false;
    S.startedAt=null;
    // Clear-Site-Data may fire before the Android logout request follows its
    // redirect. Keep that request alive until it switches to the local profile.
    if (!globalThis.dlAndroid?.loggingOut) location.reload();
  }
});
window.addEventListener('pageshow',e=>{
  if (!e.persisted) return;
  syncTimerTab();
  if (S.startedAt) { saveTimerState(); tick(); }
});

// ---- API 调用 ----
async function api(path, opts={}) {
  if (globalThis.dlAndroid?.local) {
    const result=await dlAndroid.request('api',{path,method:opts.method || 'GET',body:opts.body});
    const failed=!result || result.retryable;
    setNet(!failed);
    return result || {ok:false,retryable:true,error:'本机存储暂时不可用'};
  }
  let res;
  try {
    res = await fetch(path, {
      mode: 'same-origin',
      method: opts.method || 'GET',
      keepalive: !!opts.keepalive,
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch(e) {
    setNet(false);
    return { ok:false, retryable:true, error:'无法连接后端' };
  }
  authExpired = res.status === 401;
  setNet(true);
  const j = await res.json().catch(() => null);
  if (!j || typeof j.ok!=='boolean') return {ok:false,retryable:true,error:'响应解析失败'};
  if (!res.ok) j.retryable=res.status===401 || res.status===429 || res.status>=500;
  return j;
}

function setNet(ok) {
  offline = !ok;
  document.body.classList.toggle('offline', offline);
  updateSyncStatus();
}

// ---- 提示 ----
function toast(msg, type='ok') {
  const t = document.createElement('div');
  t.className = 'toast' + (type==='err' ? ' err' : type==='warn' ? ' warn' : '');
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3000);
}

// ---- 模态框 ----
const dialogs = [];
function openModal(id) {
  const el = $('#'+id);
  if (el.classList.contains('open')) return;
  dialogs.push({el, previous:document.activeElement});
  $('#app').inert = true;
  $('#fsLayer').inert = true;
  if (dialogs.length > 1) dialogs.at(-2).el.inert = true;
  el.classList.add('open');
  el.style.zIndex = 100 + dialogs.length;
  document.body.classList.add('modal-on');
  fitViewport();
  $('.modal-panel',el).scrollTop=0;
  if (id==='sceneModal') $('.modal-body',el).scrollTop=0;
  const first = $$('input:not([readonly]),textarea,select',el).find(b=>!b.disabled && b.getClientRects().length) ||
    $$('.modal-body button:not([disabled],[hidden])',el).find(b=>b.getClientRects().length);
  (first || el.querySelector('.x') || el).focus({preventScroll:true});
}
function closeModal(id) {
  const index = dialogs.findIndex(d => d.el.id === id);
  if (index < 0) return;
  const [{el,previous}] = dialogs.splice(index,1);
  el.classList.remove('open');
  el.inert = false;
  if (dialogs.length) dialogs.at(-1).el.inert = false;
  else {
    document.body.classList.remove('modal-on');
    $('#app').inert = fsActive || exiting;
    $('#fsLayer').inert = false;
  }
  if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({preventScroll:true});
}
$$('.modal').forEach(m => {
  const label = $('.modal-top',m);
  m.setAttribute('role','dialog');
  m.setAttribute('aria-modal','true');
  m.setAttribute('aria-label',label?.textContent.replace('✕','').trim() || '详情');
  m.tabIndex = -1;
  $('.x',m)?.setAttribute('aria-label','关闭');
  m.addEventListener('click', e => {
    if (!m.dataset.locked && (e.target===m || e.target.closest('.x,[data-close]'))) closeModal(m.id);
  });
});
document.addEventListener('keydown', e => {
  const m = dialogs.at(-1)?.el;
  if (!m || e.isComposing) return;
  if (e.key === 'Escape' && !m.dataset.locked) {
    e.preventDefault(); closeModal(m.id);
  }
  if (e.key !== 'Tab') return;
  const items = $$('input,textarea,button,select,a[href]',m).filter(el => !el.disabled && el.getClientRects().length);
  const next = e.shiftKey ? items.at(-1) : items[0];
  if (document.activeElement === (e.shiftKey ? items[0] : items.at(-1)) || !items.includes(document.activeElement)) {
    e.preventDefault(); next?.focus();
  }
});

// ---- 音效 ----
let AC = null;
function ac() {
  if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
  if (AC.state==='suspended') AC.resume();
  return AC;
}
function beep(f, dur, delay=0, type='square', vol=.24) {
  try {
    const t = ac().currentTime + delay;
    const o = ac().createOscillator();
    const g = ac().createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t+0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
    o.connect(g); g.connect(ac().destination);
    o.start(t); o.stop(t+dur+0.05);
  } catch(e) {}
}
function playWhistle() {
  if (!S.opts.sound || (globalThis.dlAndroid?.hasAlerts && document.hidden)) return;
  beep(659, .52, 0, 'sine', .16);
  beep(830, .55, .18, 'sine', .14);
  beep(988, .84, .35, 'sine', .12);
}

// ---- 后台保活：只循环零值 PCM，不向扬声器输出持续定音 ----
// 浏览器仍可能挂起后台页面，计时以实际截止时间为准，而非依赖音频回调。
let keepaliveSource = null;
function startKeepalive() {
  stopKeepalive();
  if (!S.opts.sound || globalThis.dlAndroid) return;
  try {
    const ctx = ac();
    const source = ctx.createBufferSource();
    // AudioBuffer 默认每个采样点都是 0；最大系统音量下也没有人为底噪。
    source.buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    source.loop = true;
    source.connect(ctx.destination);
    source.start();
    keepaliveSource = source;
  } catch(e) {}
}
function stopKeepalive() {
  if (!keepaliveSource) return;
  try { keepaliveSource.stop(); } catch(e) {}
  try { keepaliveSource.disconnect(); } catch(e) {}
  keepaliveSource = null;
}

// ---- 系统媒体接口（Media Session）：锁屏/系统媒体栏常驻进度 + 播放控制 ----
function mediaSessionOK() {
  return 'mediaSession' in navigator && 'MediaMetadata' in window;
}
function updateMediaSession() {
  if (!mediaSessionOK()) return;
  try {
    if (!navigator.mediaSession.metadata) {
      navigator.mediaSession.setActionHandler('play', () => { if (!dialogs.length) startTimer(); });
      navigator.mediaSession.setActionHandler('pause', () => pauseTimer());
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        if (S.mode === 'focus') {
          const every = Math.max(1, S.opts.longEvery || 4);
          switchMode(S.round>0 && S.round%every===0 ? 'long' : 'short');
        }
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => { if (S.mode !== 'focus') switchMode('focus'); });
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'DLPromo · '+MODES[S.mode],
      artist: 'DLPromo',
      album: clockProgress()+' · '+(S.running ? '运行中' : '已暂停')
    });
    navigator.mediaSession.playbackState = S.running ? 'playing' : 'paused';
  } catch(e) {}
}
function clearMediaSession() {
  if (!mediaSessionOK()) return;
  try {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
    ['play','pause','nexttrack','previoustrack'].forEach(a => navigator.mediaSession.setActionHandler(a, null));
  } catch(e) {}
}

// ---- 通知 ----
// 网页通知：只在专注状态切换时弹一次（开始/暂停），不再每秒刷新，避免手机端通知持续闪烁
let progressNotif = null;
let lastNotifUpdate = 0;                    // 进度通知刷新节流

function notifEnabled() {
  return S && S.opts.notify && !globalThis.dlAndroid && 'Notification' in window;
}
function notifOK() {
  return notifEnabled() && Notification.permission === 'granted';
}

// 请求/校验通知权限（需在用户手势内调用）
async function requestNotifPermission() {
  if (!notifEnabled()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const p = await Notification.requestPermission();
    return p === 'granted';
  } catch(e) { return false; }
}

// 事件通知（计时结束等）：常驻显示，同 tag 后到替先
function notify(title, body, scheduled=false) {
  if (globalThis.dlAndroid) {
    if (!scheduled && S.opts.notify) dlAndroid.send('event',{title,body,sound:S.opts.sound});
    return;
  }
  if (!notifOK()) return;
  const options={body,tag:'pomo-event',requireInteraction:true,icon:'/static/icon-192.png'};
  try { new Notification(title,options); }
  catch (_) {
    // 移动浏览器通常只允许服务工作线程发系统通知。
    navigator.serviceWorker?.getRegistration()
      .then(reg=>reg?.showNotification(title,options)).catch(()=>{});
  }
}

function progressText() {
  const state = S.running ? '运行中' : '已暂停';
  return state+' · '+clockProgress()+' · '+MODES[S.mode];
}

// 进度通知：状态切换时弹一次（同 tag 覆盖），点击回到页面
function showProgressNotif() {
  if (!notifOK()) return;
  try {
    const n = new Notification('DLPromo · '+MODES[S.mode], {
      body: progressText(),
      tag: 'pomo-progress',
      requireInteraction: true,
      silent: true
    });
    n.onclick = () => { try { window.focus(); n.close(); } catch(e){} };
    progressNotif = n;
  } catch(e) { progressNotif = null; }
}

function closeProgressNotif() {
  if (progressNotif) { try { progressNotif.close(); } catch(e){} progressNotif = null; }
}

// 状态切换时刷新进度通知 + 系统媒体卡片
function maybeUpdateProgressNotif(force) {
  const now = Date.now();
  if (!force && now - lastNotifUpdate < 1000) return;
  lastNotifUpdate = now;
  showProgressNotif();        // 未授权通知时内部自行跳过
  updateMediaSession();       // 系统媒体卡片（无需通知权限）
}

// ---- 渲染计时器 ----
const MODES = timing.names;
function clockProgress() {
  const face=timing.face(S);
  return (S.mode==='interval'?face.detail+' · ':'')+(S.mode==='countup'?'已用 ':'剩余 ')+face.text;
}
function writeDigit(el,c) {
  el.textContent=c;
  el.classList.toggle('colon',c===':');
  el.style.setProperty('--glyph',(c===':' ? 10 : Number(c))*10+'%');
  return el;
}
function displayTime(el, text) {
  if (el.textContent === text && el.children.length) return;
  el.classList.toggle('hours', text.length > 5);
  el.classList.toggle('hms', text.split(':').length===3);
  // Keep each column stable. Only changed digits are inked in typewriter mode.
  if (el.children.length !== text.length) {
    el.replaceChildren(...Array.from(text,c=>writeDigit(document.createElement('span'),c)));
  } else {
    Array.from(text).forEach((c,i) => {
      const digit = el.children[i];
      if (digit.textContent === c) return;
      writeDigit(digit,c);
      if (document.documentElement.dataset.clock === 'typewriter' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        digit.animate([{opacity:.55, transform:'translateY(0.045em)'},{opacity:1, transform:'none'}], {duration:155});
      }
    });
  }
  const parts=text.split(':').map(Number);
  el.setAttribute('aria-label',(parts.length===3?parts.shift()+' 小时 ':'')+parts[0]+' 分 '+parts[1]+' 秒');
}
function render() {
  const face=timing.face(S), time=face.text;
  const mode = MODES[S.mode], active = !!S.startedAt, rest = timing.isBreak(S.mode);
  const finished = active && S.total>0 && S.remain===0;
  const deadline = new Date(S.endAt);
  let status = S.running ? pad(deadline.getHours())+':'+pad(deadline.getMinutes())+' 结束' : '已暂停';
  if (S.mode==='interval') status=face.detail+(active && !S.running?' · 已暂停':'');
  if (S.mode==='countup' && (!active || S.running)) status=S.timers.reminder?'每 '+S.timers.reminder+' 分钟提醒':'';
  document.body.dataset.mode = S.mode;
  document.body.classList.toggle('running', S.running);
  document.body.classList.toggle('session', active);
  document.body.style.setProperty('--elapsed', S.total ? 100*(1-S.remain/S.total)+'%' : '0%');
  document.title = active ? time+' · '+face.detail+' | DLPromo' : $('#viewTitle').textContent+' · DLPromo';
  displayTime($('#time'),time);
  if (fsActive && !window.examTimer?.renderFullscreen()) {
    displayTime($('#fsTime'),time);
    $('#fsSub').textContent = finished?'计时结束':face.detail+(active && !S.running?' · 已暂停':'');
    $('#fsTask').textContent = rest ? '' : $('#taskInput').value.trim();
    $('#fsHint').textContent = finished?'查看结果':S.running ? '点击暂停' : (active ? '点击继续' : '点击开始');
  }
  $('#timerStatus').hidden = !status || (!active && !['interval','countup'].includes(S.mode));
  $('#timerStatus').textContent = finished?'计时结束':status;
  $('#taskField').hidden = rest;
  $('#breakHint').hidden = !rest;
  if (rest) renderBreakHint();
  $('#taskInput').readOnly = active;
  $('#taskInput').placeholder = active ? '未命名专注' : '选择或输入专注任务';
  $('#taskPick').hidden = active;
  $('#btnStart').hidden = S.running;
  $('#btnPause').hidden = !S.running;
  $('#btnStart span').textContent = finished?'查看结果':(active ? '继续' : '开始')+mode;
  $('#btnEnd').hidden = finished || (!active && !rest);
  $('#btnEnd span').textContent = rest ? (active ? '结束休息' : '跳过休息') : '结束';
  $('#btnCustom').hidden = active || rest;
  $('#btnNote').hidden = !active || rest || finished;
  $('#btnNote').classList.toggle('written',!!S.note?.trim());
  $('#miniTimer').hidden = !active || ['home','focus'].includes(document.body.dataset.view);
  $('#miniTime').textContent = time;
  $('#miniMode').textContent = finished?'已结束':S.running ? (S.mode==='interval'?face.detail:mode+'中') : '已暂停';
  $('#miniToggle').hidden=finished;
  $('#miniToggle').setAttribute('aria-label',S.running ? '暂停' : '继续');
  $('#miniToggle use').setAttribute('href',S.running ? '#i-pause' : '#i-play');
  const interval=S.mode==='interval';
  const every = interval?S.timers.rounds:Math.max(1,S.opts.longEvery);
  const count = interval ? Math.floor(face.work/S.timers.work) :
    S.round && (S.round % every || (S.mode === 'long' ? every : 0));
  $('#cycleLabel').textContent = interval ? face.detail+' · 已专注 '+timing.format(face.work) : count+' / '+every+' 个番茄';
  const dots = $('#cycleDots');
  if (dots.dataset.cycle !== count+'/'+every) {
    dots.dataset.cycle = count+'/'+every;
    dots.innerHTML = Array.from({length:every},(_,i) => '<i class="'+(i<count?'filled':'')+'"></i>').join('');
  }
  if (!timing.standalone(S.mode)) $('#durationSummary').textContent = '专注 '+S.durations.focus+' 分钟 · 短休 '+S.durations.short+' 分钟 · 每 '+every+' 轮长休 '+S.durations.long+' 分钟';
  $('.poster em').textContent=timing.standalone(S.mode)?mode:(rest ? S.durations.focus : S.total/60)+' + '+S.durations[S.mode==='long'?'long':'short'];
  timerTools.render();
  globalThis.dlAndroid?.update?.();
  for(const b of $$('#presets button[data-min],#modeTabs button')) {
    const isMode = !!b.dataset.mode;
    const chosen = isMode ? b.dataset.mode === S.mode : +b.dataset.min === S.durations.focus;
    b.classList.toggle('active',chosen);
    b.setAttribute('aria-pressed',String(chosen));
    b.disabled = active && (!isMode || !chosen);
    b.title = b.disabled ? '请先结束本轮计时' :
      b.dataset.mode==='focus'?'番茄专注':b.dataset.mode==='interval'?'间歇计时':'';
  }
}

// ---- 沉浸式全屏 ----
let fsActive = false;
let fsPrevious;
let localTimeUpdate;
// 有的平板转屏后仍报告竖屏高度。导航使用窗口高度，弹窗还要避开软键盘。
function fitViewport() {
  const root=document.documentElement;
  const viewport=window.visualViewport;
  const layout=root.clientHeight;
  const heights=[innerHeight,layout];
  if (Math.abs(screen.width-innerWidth)<4) heights.push(screen.height);
  else if (Math.abs(screen.height-innerWidth)<4) heights.push(screen.width);
  const height=Math.min(...heights.filter(h=>h>0));
  if (!Number.isFinite(height)) return;
  const visible=viewport?.scale===1 && viewport.height>0 ? Math.min(height,viewport.height) : height;
  const offset=visible<height ? Math.min(height-visible,Math.max(0,viewport.offsetTop)) : 0;
  root.style.setProperty('--window-height',height+'px');
  root.style.setProperty('--viewport-tail',Math.max(0,layout-height)+'px');
  root.style.setProperty('--overlay-height',visible+'px');
  root.style.setProperty('--overlay-top',offset+'px');
}
fitViewport();
window.addEventListener('pageshow',fitViewport);
window.addEventListener('resize',fitViewport);
window.visualViewport?.addEventListener('resize',fitViewport);
window.visualViewport?.addEventListener('scroll',()=>{ if (dialogs.length || fsActive) fitViewport(); });
window.screen.orientation?.addEventListener('change',fitViewport);
// Change only at a local minute boundary, even when the countdown is paused.
function updateLocalTime() {
  clearTimeout(localTimeUpdate);
  if (!fsActive || document.hidden) return;
  const now = new Date();
  const time = pad(now.getHours())+':'+pad(now.getMinutes());
  const label = $('#fsLocalTime');
  label.dateTime = label.textContent = time;
  label.setAttribute('aria-label','当前时间 '+time);
  localTimeUpdate = setTimeout(updateLocalTime, 60000-now.getSeconds()*1000-now.getMilliseconds());
}
document.addEventListener('visibilitychange',updateLocalTime);

function openFS() {
  if (fsActive || dialogs.length) return;
  fsPrevious = document.activeElement;
  fsActive = true;
  updateLocalTime();
  $('#app').inert = true;
  $('#fsLayer').classList.add('open');
  document.body.classList.add('fs-on');
  fitViewport();
  const el = document.documentElement;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  // The CSS layer also works on mobile browsers without the Fullscreen API.
  if (request && !globalThis.dlAndroid && !document.fullscreenElement) {
    try { request.call(el)?.catch(()=>{}); } catch {}
  }
  render();
  $('#fsTap').focus({preventScroll:true});
}
function closeFS() {
  if (!fsActive) return;
  fsActive = false;
  window.examTimer?.leaveFullscreen();
  clearTimeout(localTimeUpdate);
  $('#fsLayer').classList.remove('open');
  $('#app').inert = !!dialogs.length;
  document.body.classList.remove('fs-on');
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try { exit?.call(document)?.catch(()=>{}); } catch {}
  }
  render();
  fsPrevious?.focus({preventScroll:true});
}
for(const event of ['fullscreenchange','webkitfullscreenchange']) document.addEventListener(event, () => {
  if (fsActive && !document.fullscreenElement && !document.webkitFullscreenElement) closeFS();
  else fitViewport();
});

// ---- 计时器控制 ----
function tick() {
  if (!S.running) return;
  const now=Date.now();
  const previous=S.total?S.total-S.remain:S.counted;
  if (S.total) {
    S.remain=Math.max(0,Math.min(S.total,Math.ceil((S.endAt-now)/1000)));
    if (!S.remain) { onTimerEnd(); return; }
  } else S.counted=Math.floor(actualElapsedSeconds(now));
  const elapsed=S.total?S.total-S.remain:S.counted;
  if (elapsed===previous) return;
  const message=timing.milestone(S.mode,S.timers,previous,elapsed);
  if (message) {
    playWhistle();
    toast(message);
    notify(MODES[S.mode]+'提醒',message,true);
  }
  render();
  updateMediaSession();        // 系统媒体卡片实时刷新（不弹通知）；网页进度通知只在状态切换时弹一次
}

function startTimer() {
  if (S.running || exiting || (saving && S.startedAt)) return;
  const snap=readLocal(TIMER_KEY,null);
  if (timerConflict(snap)) {
    syncTimerTab();
    toast('请在提示栏恢复尚未结束的计时','warn');
    return;
  }
  window.examTimer?.pause();
  if (focusInProgress() && pendingQuit() && S.opts.requireReason) { showBackModal(); return; }
  if (S.startedAt && S.total && !S.remain && timing.standalone(S.mode)) { closeFS(); timerTools.result(); return; }
  if (S.startedAt && S.remain<=0 && S.mode==='focus') { autoSettleDone(); return; }
  if (S.total && S.remain <= 0) {
    S.total = timing.duration(S.mode,S.durations,S.timers);
    S.remain = S.total;
  }
  S.running = true;
  // S.remain is rounded for display only. Never round each pause into the deadline.
  S.segStart = Date.now();
  S.endAt = S.total ? S.segStart + S.total*1000 - Math.round(S.acc*1000) : 0;
  S.stoppedAt=0;
  if (!S.startedAt) S.startedAt = new Date(S.segStart);
  if (!S.sessionId) S.sessionId = newSessionId();
  S.tickId = setInterval(tick, 200);
  // 请求通知权限并常驻显示剩余进度
  if (notifEnabled() && Notification.permission === 'default') {
    requestNotifPermission().then(granted => { if (granted && S.running) maybeUpdateProgressNotif(true); });
  }
  startKeepalive();                   // 后台保活音频 + 注册系统媒体接口
  saveTimerState();
  render();
  syncWakeLock();
  maybeUpdateProgressNotif(true);
}

function pauseTimer() {
  if (!S.running) return;
  clearInterval(S.tickId);
  S.tickId = null;
  const now = Date.now();
  if (S.total && now >= S.endAt) { onTimerEnd(); return false; }
  S.acc = actualElapsedSeconds(now);
  S.stoppedAt=now;
  if (S.total) S.remain = Math.min(S.total, Math.ceil((S.endAt - now)/1000));
  else S.counted=Math.floor(S.acc);
  S.segStart = null;
  S.running = false;
  saveTimerState();
  render();
  syncWakeLock();
  stopKeepalive();
  maybeUpdateProgressNotif(true);          // 暂停：进度通知标记为「已暂停」
}

function resetTimer() {
  clearTimerState(S.sessionId);
  S.note='';
  S.endAt=0;
  if (S.running) { clearInterval(S.tickId); S.tickId = null; S.running = false; }
  S.total = timing.duration(S.mode,S.durations,S.timers);
  S.remain = S.total;
  S.counted=0;
  S.laps=[];
  S.stoppedAt=0;
  S.startedAt = null;
  S.sessionId = null;
  S.acc = 0;
  S.segStart = null;
  render();
  syncWakeLock();
  stopKeepalive();
  closeProgressNotif();
  clearMediaSession();
}

function switchMode(mode) {
  if (!Object.hasOwn(MODES,mode) || mode === S.mode || S.startedAt || saving) return;
  S.mode = mode;
  saveSettings();
  resetTimer();
}

// 实际已专注的秒数（排除暂停时间）
function actualElapsedSeconds(now=Date.now()) {
  const segment=S.running && S.segStart!=null ? Math.max(0,now-S.segStart) : 0;
  const seconds=(Math.round(S.acc*1000)+segment)/1000;
  return S.total?Math.min(seconds,S.total):seconds;
}

// ---- 计时结束 ----
function onTimerEnd() {
  if (timerConflict(readLocal(TIMER_KEY,null))) { syncTimerTab(); return; }
  clearInterval(S.tickId); S.tickId = null;
  S.running = false; S.remain = 0; S.acc = S.total; S.segStart = null;
  S.stoppedAt=S.endAt;
  saveTimerState();
  render();
  syncWakeLock();
  stopKeepalive();
  closeProgressNotif();                    // 常驻进度通知结束，改由事件通知提示结果
  clearMediaSession();
  if (timing.standalone(S.mode)) {
    playWhistle();
    notify(MODES[S.mode]+'结束', S.mode==='interval'?S.timers.rounds+' 轮专注已完成':'时间到了',true);
    closeFS();
    closeModal('noteModal');
    timerTools.result();
  } else if (S.mode === 'focus') {
    playWhistle();
    notify('番茄结束', '本轮 '+S.total/60+' 分钟已完成',true);
    // 横屏全屏 + 开启自动休息：保持全屏直接接休息，不退回竖屏
    if (!(fsActive && S.opts.autoShort)) closeFS();
    autoSettleDone();
  } else {
    playWhistle();
    notify('休息结束', '准备开始下一轮专注',true);
    // 横屏全屏 + 开启自动专注：保持全屏直接接专注，不退回竖屏
    if (!(fsActive && S.opts.autoFocus)) closeFS();
    S.mode = 'focus'; resetTimer();
    if (S.opts.autoFocus) startTimer();
  }
}

// 专注自然结束：自动入账并跳转休息
function autoSettleDone() {
  const planned = S.total/60;
  saveRecord('done', planned, planned, '');
}

function endSession() {
  if (saving) return;
  if (S.running && pauseTimer() === false) return;
  if (timing.standalone(S.mode)) {
    if (S.startedAt) { closeFS(); timerTools.result(); }
    return;
  }
  // 休息模式：提前结束，直接切回专注
  if (S.mode !== 'focus') {
    closeFS();
    playWhistle();
    notify('休息已结束', '开始下一轮专注');
    S.mode = 'focus'; resetTimer();
    if (S.opts.autoFocus) startTimer();
    return;
  }
  if (S.remain <= 0 && !S.running) { closeFS(); autoSettleDone(); return; }
  if (!S.startedAt) { toast('还没有开始计时','warn'); return; }
  closeFS();
  openEndModal(true);
}

// ---- 结算 ----
function openEndModal(early) {
  const planned = S.total/60;
  let elapsedMin = planned;
  if (early && S.startedAt) {
    elapsedMin = Math.max(0, Math.min(planned, Math.round(actualElapsedSeconds()/60)));
  }
  PENDING = { early, planned, elapsedMin: elapsedMin };
  $('#endTitle').textContent = early ? '提前结束' : '计时结束';
  $('#endDesc').innerHTML = early
    ? '本轮计划 <b>'+planned+'</b> 分钟 · 已实际专注 <b>'+elapsedMin+'</b> 分钟<br>请选择结算方式：'
    : '本轮 <b>'+planned+'</b> 分钟已完成，专注入账。';
  // 自然结束：只显示完成；提前结束：显示跳过+放弃，隐藏完成
  $('#btnDone').style.display = early ? 'none' : '';
  $('#btnSkip').style.display = early ? '' : 'none';
  $('#btnAbandon').style.display = early ? '' : 'none';
  $('#btnDone').textContent = '完成 · 入账 '+planned+' 分钟';
  $('#btnSkip').textContent = '跳过 · 按 '+planned+' 分钟入账';
  $('#btnAbandon').textContent = '放弃 · 不计入总时长';
  const notes = $('#endModal .end-notes');
  if (notes) notes.style.display = early ? '' : 'none';
  openModal('endModal');
}

function recordDone() { saveRecord('done', PENDING.planned, PENDING.planned, ''); }
function recordSkip() { saveRecord('skip', PENDING.planned, PENDING.elapsedMin, ''); }
function recordAbandon() {
  closeModal('endModal');
  $('#abInfo').innerHTML = '计划 <b>'+PENDING.planned+'</b> 分钟 · 实际专注 <b>'+PENDING.elapsedMin+'</b> 分钟<br><span style="color:var(--red)">不计入总专注时间</span>';
  $('#abReason').value = S.note || '';
  openModal('abandonModal');
}

// ---- 本轮随手记与加时 ----
function openNote() {
  if (!focusInProgress() || saving) return;
  $('#noteTask').textContent=$('#taskInput').value.trim() || '未命名专注';
  $('#sessionNote').value=S.note || '';
  $('#noteState').textContent='随本轮保存，可在专注记录中搜索';
  renderNote();
  openModal('noteModal');
}

function renderNote() {
  $('#noteLength').textContent=$('#sessionNote').value.length+' / 500';
  $('.note-time').hidden=S.mode!=='focus';
  $('#noteDuration').textContent='本轮计划 '+S.total/60+' 分钟';
  $('#extendFocus').disabled=S.total>595*60 || S.remain<=0;
  $('#btnNote').classList.toggle('written',!!S.note?.trim());
}
$('#btnNote').onclick=openNote;
$('#sessionNote').oninput=e=>{
  if (!focusInProgress()) return;
  S.note=e.target.value;
  $('#noteState').textContent=saveTimerState()?'已保存在本机，结算后写入备注':'本机保存失败';
  renderNote();
};
$('#extendFocus').onclick=()=>{
  if (S.mode!=='focus' || !focusInProgress() || saving || S.total>595*60 || S.remain<=0) return;
  if (S.running && S.endAt<=Date.now()) { tick(); return; }
  S.total+=300;
  S.remain+=300;
  if (S.running) S.endAt+=300000;
  saveTimerState();
  renderNote();
  render();
  maybeUpdateProgressNotif(true);
};

// 下轮任务始终由用户确认，休息的计时和轮次不受影响。
let suggestedNext='';
function renderBreakHint() {
  const task=$('#taskInput').value.trim();
  const offer=!!suggestedNext && suggestedNext!==task;
  const hint=$('#breakHint span'), next=$('#nextTask');
  hint.hidden=offer;
  next.hidden=!offer;
  const message=offer ? '下轮选择「'+suggestedNext+'」' : S.mode==='short'?'放松双眼，看看远处':'起身活动一下，喝杯水';
  const label=offer?next:hint;
  if (label.textContent!==message) label.textContent=message;
}
document.addEventListener('deskupdate',()=>{
  suggestedNext=window.planner?.today().find(t=>t.completed_pomos<t.target_pomos)?.name || '';
  if (timing.isBreak(S.mode)) renderBreakHint();
});
$('#nextTask').onclick=()=>{
  if (!suggestedNext || !timing.isBreak(S.mode)) return;
  $('#taskInput').value=suggestedNext;
  $('#taskInput').dispatchEvent(new Event('input'));
  saveTimerState();
  renderBreakHint();
  toast('已选为下轮专注任务');
};

// ---- 离线写入队列 ----
function queueRecord(payload) {
  const q = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
  const index = q.findIndex(record => record.session_id === payload.session_id);
  if (index >= 0) q[index] = payload;
  else q.push(payload);
  storeImportant(PENDING_KEY,q);
  updateSyncStatus();
  renderRecords();
  document.dispatchEvent(new Event('deskupdate'));
}

function flushQueue(newEntry=false) {
  if (flushing) return newEntry ? flushing.then(()=>flushQueue(true)) : flushing;
  const run = async () => {
    // 先持久化旧队列的 ID，确保失败后重试使用同一个幂等键。
    const queue = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    if (!queue.length) return;
    for (const payload of queue) {
      if (!payload.session_id) payload.session_id = newSessionId();
    }
    storeImportant(PENDING_KEY,queue);
    let synced = false;
    for (const payload of queue) {
      const result = await api('/api/records', { method:'POST', body:payload });
      if (!result?.ok) {
        syncError = result?.error || '同步暂未完成';
        if (result?.retryable) break;
        continue;
      }
      // 重新读取，保留上传期间新加入的记录。
      const rest = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]')
        .filter(p => p.session_id !== payload.session_id);
      if (rest.length) localStorage.setItem(PENDING_KEY, JSON.stringify(rest));
      else localStorage.removeItem(PENDING_KEY);
      synced = true;
      updateSyncStatus();
    }
    if (synced) {
      if (!newEntry) toast(globalThis.dlAndroid?.local?'专注记录已存本机':'专注记录已同步','ok');
      await Promise.all([loadRecords(false,true), loadStats(), loadTasks()]);
    }
  };
  flushing = syncExclusive(PENDING_KEY,run)
    .catch(()=>{ syncError='同步中断，请重试'; })
    .finally(() => { flushing = null; updateSyncStatus(); });
  updateSyncStatus();
  return flushing;
}

async function saveRecord(kind, planned, actual, reason) {
  if (saving || !S.startedAt) return;
  if (timerConflict(readLocal(TIMER_KEY,null))) { syncTimerTab(); return; }
  saving = true;
  const end = timing.standalone(S.mode) ? new Date(Math.max(+S.startedAt,S.stoppedAt || Date.now()))
    : kind==='done' && S.endAt ? new Date(Math.min(S.endAt,Date.now())) : new Date();
  const id=S.sessionId || (S.sessionId=newSessionId());
  try {
    // 先落盘再切换模式。慢连接、服务器暂不可用和重载都不应卡住下一轮。
    queueRecord({
      session_id:id, kind, task:$('#taskInput').value.trim(),
      planned_minutes:planned, actual_minutes:actual, reason:reason || S.note?.trim() || '',
      start_at:fmtDT(S.startedAt), end_at:fmtDT(end)
    });
  } catch (_) {
    saving=false;
    toast('本机保存失败，请检查浏览器存储空间后重试','err');
    return;
  }
  closeModal('noteModal');
  closeModal('endModal');
  closeModal('abandonModal');
  closeModal('timerResult');
  saving=false;
  afterRecord(kind);
  toast(kind==='abandon'?'已记录放弃，实际专注 '+actual+' 分钟':'已入账 '+planned+' 分钟专注',kind==='abandon'?'warn':'ok');
  await flushQueue(true);
  if (readLocal(PENDING_KEY,[]).some(r=>r.session_id===id))
    toast(globalThis.dlAndroid?.local?'记录已暂存，稍后自动重试写入':'记录已存本机，稍后自动重试同步','warn');
}

function afterRecord(kind) {
  // 独立计时手动保存与补记一样，计入任务和每日目标，不推进番茄长休周期。
  if (timing.standalone(S.mode)) { resetTimer(); return; }
  const settledId=S.sessionId;
  S.startedAt=null;
  S.sessionId=null;
  S.acc=0;
  S.endAt=0;
  S.segStart=null;
  S.note='';
  if (kind !== 'abandon') S.round++;
  const every = Math.max(1, S.opts.longEvery||4);
  const isLong = S.round>0 && S.round%every===0;
  S.mode = kind==='abandon' ? 'short' : (isLong ? 'long' : 'short');
  S.total = S.durations[S.mode]*60;
  S.remain = S.total;
  saveSettings();
  clearTimerState(settledId);
  render();
  if (kind !== 'abandon' && S.opts.autoShort) startTimer();
}

// ---- 数据刷新 ----
async function refreshAll() {
  await Promise.all([loadRecords(false,true), loadStats(), renderQuitHeatmap(), loadFeatures(),window.examTimer?.store.sync()]);
  updateTaskList();
  render();
  await Promise.all([flushQueue(), flushAuxQueue()]);
}

let statsRequest = 0;
async function loadStats() {
  const request = ++statsRequest;
  const tzo = new Date().getTimezoneOffset();
  const j = await api('/api/stats?days=365&tz_offset='+(-tzo));
  if (request !== statsRequest) return;
  if (j.ok) {
    STATS = j.data;
    cacheLocal('pomo_stats',STATS);
  } else {
    try { STATS = JSON.parse(localStorage.getItem('pomo_stats')||'null'); } catch(e) { STATS=null; }
  }
  renderStats();
  document.dispatchEvent(new Event("deskupdate"));
  renderHeatmap();
  focusReport.refresh();
}

// ---- 渲染统计 ----
function renderStats() {
  if (!STATS) return;
  const c = STATS.counts || {};
  const actual = metric === 'actual';
  $('#chipToday').textContent = fmtHM((actual ? STATS.today_actual_minutes : STATS.today_minutes)||0);
  $('#chipWeek').textContent = fmtHM((actual ? STATS.week_actual_minutes : STATS.week_minutes)||0);
  const alltime = (actual ? STATS.alltime_actual_minutes : STATS.alltime_minutes)||0;
  $('#chipTotal').textContent = fmtHM(alltime);
  $('#statDone').textContent = c.done||0;
  $('#statSkip').textContent = c.skip||0;
  $('#statAbandon').textContent = c.abandon||0;
  $('#statStreak').textContent = STATS.streak+' 天';
  $('#statAvg').textContent = (actual ? STATS.avg30_actual||0 : STATS.avg30)+' 分';
  renderDualStats();
}

// ---- 渲染热力图 ----
function dayMinutes(d) {
  return (metric === 'actual' ? d?.actual_minutes : d?.minutes) || 0;
}
function drawCalendar(box, days, isQuit = false) {
  if (!days?.length) { box.replaceChildren(); return; }
  const start = new Date(days[0].date+'T12:00:00');
  const offset = start.getDay();
  const cols = [];
  for (let i=-offset;i<days.length;i+=7) {
    let label = '';
    const cells = [];
    for (let k=0;k<7;k++) {
      const d=days[i+k];
      if (!d) { cells.push('<div class="hm-cell future"></div>'); continue; }
      if (d.date.endsWith('-01')) label = Number(d.date.slice(5,7))+'月';
      const n=isQuit ? d.quit_count : dayMinutes(d);
      const title=d.date+' · '+(isQuit ? '中断 '+n+' 次' : n+' 分钟');
      const tab = i+k===days.length-1 ? 0 : -1;
      cells.push('<button class="hm-cell" data-date="'+d.date+'" data-l="'+(isQuit?quitLevel(n):level(n))+'" tabindex="'+tab+'" title="'+title+'" aria-label="'+title+'"></button>');
    }
    cols.push('<div class="hm-col">'+cells.join('')+'<div class="hm-ml">'+label+'</div></div>');
  }
  const old = document.activeElement?.closest('.hm-cols') === box ? document.activeElement.dataset.date : '';
  box.innerHTML = cols.join('');
  if (old) box.querySelector('[data-date="'+old+'"]')?.focus({preventScroll:true});
  else box.scrollLeft=box.scrollWidth;
}
for (const box of $$('.hm-cols')) {
  box.addEventListener('click', e => {
    const date = e.target.closest('[data-date]')?.dataset.date;
    if (!date) return;
    if (box.id==='hmCols') openDay(date);
    else openQuitLogs(date);
  });
  box.addEventListener('keydown', e => {
    const shift = {ArrowLeft:-7,ArrowRight:7,ArrowUp:-1,ArrowDown:1}[e.key];
    if (!shift) return;
    e.preventDefault();
    const days = $$('[data-date]',box);
    const next = days[days.indexOf(e.target)+shift];
    if (next) {
      $('[tabindex="0"]',box).tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    }
  });
}
function renderHeatmap() {
  const daily = STATS?.daily || [];
  drawCalendar($('#hmCols'),daily);
  const active=daily.filter(d=>dayMinutes(d)>0).length;
  const sum=daily.reduce((n,d)=>n+dayMinutes(d),0);
  $('#hmInfo').textContent = daily.length ? daily.length+' 天内专注 '+active+' 天 · 合计 '+fmtHM(sum) : '暂无缓存';
}
let dayRequest = 0;
async function openDay(ds) {
  const request = ++dayRequest;
  const params = new URLSearchParams({from:ds+' 00:00:00',to:ds+' 23:59:59',limit:1000});
  $('#dayTitle').textContent = ds;
  $('#dayTicket').hidden=true;
  $('#dayRecords').dataset.date=ds;
  $('#dayBody').textContent = '正在读取记录…';
  openModal('dayModal');
  const j=await api('/api/records?'+params);
  if (request!==dayRequest) return;
  const recs = j.ok ? j.data : readLocal('pomo_recs',[]).filter(r=>r.end_at.startsWith(ds));
  const pending = unsyncedRecords(recs).filter(r=>r.end_at.startsWith(ds));
  const total = j.summary || STATS?.daily.find(d => d.date===ds) || recordTotals(recs);
  $('#dayTicket').hidden=!total?.count;
  $('#dayTicket').onclick=()=>openTicket(ds,total);
  $('#dayTitle').textContent = ds+' · '+fmtHM(dayMinutes(total));
  const info = !j.ok ? '当前仅显示本机缓存。' : j.total>recs.length ? '这里只列出最近的 '+recs.length+' 条。' : '';
  const rows = pending.concat(recs);
  $('#dayBody').innerHTML = (info ? '<p class="feature-note">'+info+'</p>' : '') + (rows.length ? rows.map(r => {
    const time = r.start_at.slice(11,16)+'–'+r.end_at.slice(11,16);
    const n=metric==='actual' ? r.actual_minutes : r.kind==='abandon' ? 0 : r.planned_minutes;
    return '<div class="day-entry"><div class="day-row"><span class="bd bd-'+escapeHtml(r.kind)+'">'+(r.id?KIND_CN[r.kind]:'待同步')+'</span>'
      +'<span class="day-task">'+escapeHtml(r.task||'未命名专注')+'</span><span>'+escapeHtml(time)+'</span><b>'+n+' 分</b></div>'
      +(r.reason?'<p class="day-note">'+escapeHtml(r.reason)+'</p>':'')+'</div>';
  }).join('') : '<div class="empty">当天没有专注记录</div>');
}

// ---- 快捷键 ----
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || e.repeat || dialogs.length || exiting) return;
  if (fsActive && e.key === 'Escape') { closeFS(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
  if (window.examTimer?.handleKey(e)) return;
  if (e.code === 'Space' && !e.target.closest('button,a')) { e.preventDefault(); S.running ? pauseTimer() : startTimer(); }
  if (e.key.toLowerCase() === 'e' && S.startedAt) endSession();
  if (e.key.toLowerCase() === 'n' && focusInProgress()) openNote();
  if (e.key.toLowerCase() === 'l' && S.mode==='countup' && S.running) timerTools.lap();
  if (e.key.toLowerCase() === 'f') fsActive ? closeFS() : openFS();
});

// ---- 任务列表 ----
function updateTaskList() {
  const tasks = [...new Set([...(window.planner?.today() || []).map(r=>r.name), ...taskView().map(r => r.name), ...readLocal('pomo_recs',[]).map(r => r.task)].filter(Boolean))].slice(0,100);
  $('#taskList').innerHTML = tasks.map(t => '<option value="'+escapeHtml(t)+'">').join('');
}

// ---- 切出检测（手机切后台 / 锁屏 / 离开页面） ----
let quitThisHide = false;
let exiting = false;                       // 退出模式：不记录切出
let wakeLock = null;                       // Screen Wake Lock 句柄
const PENDING_QUIT_KEY = 'pomo_pending_quit';

function quitLocalNow() {
  const d = new Date();
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())
    +' '+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
}
function fmtDTLocal(v) {   // "YYYY-MM-DD HH:MM:SS" -> datetime-local value
  return v ? v.replace(' ','T') : '';
}
function dtFromLocal(v) {  // datetime-local value -> "YYYY-MM-DD HH:MM:SS"
  if (!v) return '';
  const r = v.replace('T',' ');
  return r.length===16 ? r+':00' : r;
}

function focusInProgress() {
  return S && !timing.isBreak(S.mode) && S.startedAt && (!S.total || S.remain>0);
}

// 页面切出（hidden）时调用
function onPageHidden() {
  if (exiting || globalThis.dlAndroid?.focusOverlay) return;
  // 普通倒计时即使切出也按截止时间走。轮间休息暂停，但不记为中断。
  if (!focusInProgress() || !S.running || !S.opts.pauseHidden || S.mode==='countdown') return;
  if (pauseTimer() === false) return;
  if (S.mode==='interval' && timing.face(S).resting) return;
  // 理由尚未填写期间，本次切出不重复跟踪（避免待填理由堆积）；时间上不做冷却
  if (!localStorage.getItem(PENDING_QUIT_KEY)) {
    const t = quitLocalNow();
    const event = {event_id:newSessionId(), quit_at:t, reason:''};
    if (S.opts.requireReason !== false) {
      try { storeImportant(PENDING_QUIT_KEY,event); }
      catch (_) { toast('中断信息未能保存在本机','warn'); }
    }
    queueAux('quit',event);
    try {
      const payload = JSON.stringify(event);
      if (globalThis.dlAndroid?.local) {
        flushAuxQueue(true);
      } else if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/quit', new Blob([payload], { type: 'application/json' }));
      } else {
        fetch('/api/quit', { method:'POST', keepalive:true, headers:{ 'Content-Type':'application/json' }, body: payload }).catch(()=>{});
      }
    } catch(e) {}
    const chip = $('#chipQuit');
    if (chip) chip.textContent = ((parseInt(chip.textContent,10)||0)+1)+' 次';
  }
  quitThisHide = true;
}

// 页面回来（visible）时调用
function onPageVisible() {
  if (S.running) { tick(); syncWakeLock(); }
  refreshAll();
  if (!quitThisHide) return;
  quitThisHide = false;
  if (S.opts.requireReason !== false && localStorage.getItem(PENDING_QUIT_KEY)) showBackModal();
  else toast('已记录中断，点击继续专注','warn');
}
function showBackModal() {
  $('#backTitle').textContent = '专注已暂停';
  $('#backDesc').textContent = '本轮'+clockProgress()+'，保存理由后继续计时。';
  $('#backReason').value = '';
  openModal('backModal');
}

// 保存切出理由：按本地 quit_at 精确匹配该次切出记录补理由，匹配不到则新建；
// 保存失败保留待填状态以便重试（专注必须填）
async function saveBackReason() {
  const reason = $('#backReason').value.trim();
  if (!reason) { $('#backReason').focus(); toast('请填写切出理由','warn'); return; }
  const event = pendingQuit();
  if (!event) { closeModal('backModal'); return; }
  if (event.legacy) {
    // 兼容升级前仅保存时间字符串的待填事件。
    const list = await api('/api/quit_logs?limit=500');
    if (!list.ok) { toast('旧记录需联网后补充理由','warn'); return; }
    const match = list.data.find(row => row.quit_at === event.quit_at && !row.reason);
    if (match) {
      const result = await api('/api/quit_logs/'+match.id,{method:'PATCH',body:{reason}});
      if (!result.ok) { toast(result.error,'err'); return; }
    } else if (!queueAux('quit',{event_id:newSessionId(),quit_at:event.quit_at,reason})) return;
  } else if (!queueAux('quit',{...event,reason})) return;
  localStorage.removeItem(PENDING_QUIT_KEY);
  closeModal('backModal');
  if (focusInProgress() && !S.running) startTimer();
  toast('已保存中断理由','ok');
  await flushAuxQueue(true);
}

// ---- Screen Wake Lock（专注时屏幕常亮） ----
let requestingWake=false;
function wantsWakeLock() {
  return !exiting && !document.hidden && S?.opts.wake && ((focusInProgress() && S.running) || window.examTimer?.running);
}
async function requestWakeLock() {
  if (!('wakeLock' in navigator) || wakeLock || requestingWake || !wantsWakeLock()) return;
  requestingWake=true;
  try {
    const lock=await navigator.wakeLock.request('screen');
    if (!wantsWakeLock()) { await lock.release();return; }
    wakeLock=lock;
    lock.addEventListener('release',()=>{ if (wakeLock===lock) wakeLock=null; },{once:true});
  } catch (_) { wakeLock=null; }
  finally { requestingWake=false; }
}
function releaseWakeLock() {
  if (wakeLock) { try { wakeLock.release(); } catch(e) {} wakeLock = null; }
}
function syncWakeLock() {
  if (globalThis.dlAndroid) { dlAndroid.update?.(); return; }
  if (wantsWakeLock()) requestWakeLock();
  else releaseWakeLock();
}

// ---- 退出功能（黑屏关机，不记录切出） ----
function doQuit() {
  exiting = true;
  window.examTimer?.pause();
  stopAmbience();
  if (S && S.running) pauseTimer();
  releaseWakeLock();
  if (S.startedAt) localStorage.removeItem(PENDING_QUIT_KEY);
  const shutdown = $('#shutdownLayer');
  shutdown.classList.add('open');
  shutdown.focus({preventScroll:true});
  // 关机后禁用底层界面，避免键盘操作重新进入计时器。
  for (const element of document.body.children) {
    if (element !== shutdown) element.inert = true;
  }
}

// ---- 切出热力图（红色警示） ----
function quitLevel(q) {
  if (q<=0) return 0; if (q<=1) return 1; if (q<=3) return 2;
  if (q<=6) return 3; if (q<=10) return 4; return 5;
}
// The daily history supplies both the chart and today's count.
let quitRequest = 0;
async function renderQuitHeatmap() {
  const id = ++quitRequest;
  const j = await api('/api/session_meta?days=365&tz_offset='+(-new Date().getTimezoneOffset()));
  if (id !== quitRequest) return;
  const items = j.ok ? j.data.items : readLocal('pomo_quits', []);
  if (j.ok) cacheLocal('pomo_quits',items);
  const sum = items.reduce((n,d)=>n+d.quit_count,0);
  drawCalendar($('#quitHmCols'),items,true);
  $('#quitHmInfo').textContent = items.length ? items.length+' 天 · 合计中断 '+sum+' 次' : '暂无缓存';
  const today = items.at(-1);
  $('#chipQuit').textContent = today && today.date===fmtDate(new Date()) ? today.quit_count+' 次' : '—';
}

let quitDate = '', quitListRequest = 0, quitOffset = 0;
function openQuitLogs(date) {
  quitDate = date;
  $('#quitMore').hidden=true;
  $('#quitHint').textContent = '正在读取记录…';
  $('#quitList').replaceChildren();
  openModal('quitModal');
  loadQuitList();
}
async function loadQuitList(append=false) {
  const id = ++quitListRequest;
  const offset=append?quitOffset:0;
  const more=$('#quitMore');
  more.disabled=true;
  const j = await api('/api/quit_logs?limit=50&offset='+offset+(quitDate?'&date='+quitDate:''));
  if (id !== quitListRequest) return;
  more.disabled=false;
  const box = $('#quitList');
  if (!j.ok) { $('#quitHint').textContent = globalThis.dlAndroid?.local?'无法读取本机记录，请稍后重试':'无法加载，联网后重试'; return; }
  const rows = j.data;
  quitOffset=offset+rows.length;
  more.hidden=quitOffset>=j.total;
  more.textContent='加载更多（'+quitOffset+' / '+j.total+'）';
  $('#quitHint').textContent = (quitDate ? quitDate+' · ' : '')+(j.total ? '共 '+j.total+' 条中断记录，可修改时间与理由。' : '没有中断记录。');
  if (!append) box.replaceChildren();
  box.insertAdjacentHTML('beforeend',rows.map(r => {
    const dt = fmtDTLocal(r.quit_at);
    return '<div class="quit-row" data-id="'+r.id+'">'
      +'<div class="quit-fields">'
      +'<input type="datetime-local" required step="1" class="q-time" value="'+escapeHtml(dt)+'" aria-label="切出时间">'
      +'<textarea class="q-reason" maxlength="500" rows="1" aria-label="切出理由" placeholder="切出理由">'+escapeHtml(r.reason)+'</textarea>'
      +'</div>'
      +'<div class="quit-acts">'
      +'<button class="btn btn-sm q-save">保存</button>'
      +'<button class="btn btn-sm btn-ghost danger q-del">删除</button>'
      +'</div>'
      +'</div>';
  }).join(''));
}
$('#quitList').onclick=e=>{
  const btn=e.target.closest('button');
  if (btn?.matches('.q-save')) saveQuitRow(btn);
  if (btn?.matches('.q-del')) delQuitRow(btn);
};

async function saveQuitRow(btn) {
  const row = btn.closest('.quit-row');
  const id = row.dataset.id;
  if (!$('.q-time',row).reportValidity()) return;
  const quit_at = dtFromLocal($('.q-time',row).value);
  const reason = $('.q-reason',row).value.trim();
  btn.disabled=true;
  const r = await api('/api/quit_logs/'+id, { method:'PATCH', body:{ quit_at, reason } });
  btn.disabled=false;
  if (r.ok) { toast('已保存','ok'); refreshAll(); }
  else toast(r.error||'保存失败','err');
}

async function delQuitRow(btn) {
  const row = btn.closest('.quit-row');
  const id = row.dataset.id;
  // 打开删除理由模态框
  window._delQuitId = id;
  $('#delQuitInfo').textContent='删除 '+dtFromLocal($('.q-time',row).value)+' 的记录？每天最多删除 3 条，请填写理由。';
  $('#delQuitReason').value = '';
  openModal('delQuitModal');
}

// ---- 可见性 / 生命周期 ----
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    visibilityHidden = true;
    onPageHidden();
  }
  else if (visibilityHidden) {
    visibilityHidden = false;
    onPageVisible();
  }
});
document.addEventListener('visibilitychange', releaseWakeLockOnHide);
function releaseWakeLockOnHide() {
  if (document.hidden && wakeLock) releaseWakeLock();
}

// 关闭/刷新页面：提醒未完成计时，并保存快照以便恢复
window.addEventListener('beforeunload', e => {
  if (S.running && !exiting) { e.preventDefault(); e.returnValue=''; }
});
window.addEventListener('pagehide', () => saveTimerState(true));

// 网络恢复时同步离线队列
window.addEventListener('online', refreshAll);

// ---- 设置事件绑定 ----
function bindEvents() {
  timerTools.bind();
  // 模式切换
  $$('#modeTabs button').forEach(b => {
    b.addEventListener('click', () => switchMode(b.dataset.mode));
  });
  // 开始/暂停
  $('#btnStart').addEventListener('click', startTimer);
  $('#btnPause').addEventListener('click', pauseTimer);
  $('#btnEnd').addEventListener('click', endSession);
  // Presets and settings cannot reset a live or paused session.
  $('#modalPresets').innerHTML = $('#presets').innerHTML;
  function selectPreset() {
    $$('#modalPresets button').forEach(b => {
      b.classList.toggle('active',Number(b.dataset.min)===Number($('#cuFocus').value));
    });
  }
  $('#cuFocus').oninput = selectPreset;
  $$('#modalPresets button').forEach(b => {
    b.onclick = () => { $('#cuFocus').value=b.dataset.min; selectPreset(); };
  });
  $$('#presets button[data-min]').forEach(b => {
    b.onclick = () => {
      if (S.startedAt || saving) return;
      S.durations.focus = +b.dataset.min;
      saveSettings();
      S.mode='focus';
      resetTimer();
    };
  });
  $('#btnCustom').onclick = () => {
    if (S.startedAt || saving) { toast('结束本轮后可以调整时长','warn'); return; }
    if (timing.standalone(S.mode)) { timerTools.options(); return; }
    openPomodoroSettings();
  };
  function openPomodoroSettings() {
    if (S.startedAt || saving) { toast('结束本轮后可以调整时长','warn'); return; }
    $('#cuFocus').value = S.durations.focus;
    $('#cuShort').value = S.durations.short;
    $('#cuLong').value = S.durations.long;
    $('#cuLongEvery').value = S.opts.longEvery;
    selectPreset();
    openModal('customModal');
  }
  $('[data-action=pomodoro]').onclick=openPomodoroSettings;
  $('#cuSave').onclick = () => {
    if (S.startedAt || saving) return;
    if (!$$('#customModal input').every(input=>input.reportValidity())) return;
    S.durations = {focus:+$('#cuFocus').value,short:+$('#cuShort').value,long:+$('#cuLong').value};
    S.opts.longEvery = +$('#cuLongEvery').value;
    saveSettings();
    resetTimer();
    closeModal('customModal');
    toast('已保存计时时长');
  };
  $('#cuCancel').onclick = () => closeModal('customModal');
  // 选项
  ['autoShort','autoFocus','sound','notify','wake','pauseHidden'].forEach(key => {
    const el = $('#opt'+key[0].toUpperCase()+key.slice(1));
    if (el) {
      el.checked = S.opts[key];
      el.addEventListener('change', () => {
        S.opts[key] = el.checked;
        if (key === 'wake') syncWakeLock();
        if (key === 'notify' && globalThis.dlAndroid) {
          dlAndroid.notifications(el.checked);
        } else if (key === 'notify') {
          if (el.checked) {
            if (!('Notification' in window)) { toast('当前浏览器不支持网页通知','warn'); }
            else if (Notification.permission === 'denied') { toast('通知权限已被拒绝，请在浏览器设置中开启','warn'); }
            else if (Notification.permission === 'default') {
              Notification.requestPermission().then(p => {
                if (p !== 'granted') toast('未获得通知权限，进度通知不会显示','warn');
                else if (S.running) showProgressNotif();
              });
            } else if (S.running) {
              showProgressNotif();
            }
          } else {
            closeProgressNotif();
          }
        }
        else if (key === 'sound' && S.running) {
          el.checked ? startKeepalive() : stopKeepalive();
        }
        saveSettings();
      });
    }
  });
  // 结算按钮
  $('#btnDone').addEventListener('click', recordDone);
  $('#btnSkip').addEventListener('click', recordSkip);
  $('#btnAbandon').addEventListener('click', recordAbandon);
  $('#abConfirm').addEventListener('click', () => {
    const reason = $('#abReason').value.trim();
    if (!reason) { $('#abReason').focus(); toast('请填写放弃原因','warn'); return; }
    saveRecord('abandon', PENDING.planned, PENDING.elapsedMin, reason);
  });
  $('#abCancel').addEventListener('click', () => { closeModal('abandonModal'); openEndModal(PENDING.early); });
  // 刷新
  $('#btnRefresh').addEventListener('click', refreshAll);
  // 沉浸式全屏
  $('#btnFullscreen').addEventListener('click', openFS);
  $('#fsTap').addEventListener('click', () => { if (window.examTimer?.tap()) return; S.running ? pauseTimer() : startTimer(); });
  $('#fsExit').addEventListener('click', closeFS);
  const setQuiet = enabled => {
    $('#fsLayer').classList.toggle('quiet',enabled);
    $('#fsQuiet').setAttribute('aria-pressed',String(enabled));
    $('#fsQuiet').textContent = enabled ? '显示风景' : '纯净模式';
  };
  setQuiet(readLocal('dlpromo_quiet',false));
  $('#fsQuiet').onclick = () => {
    const enabled = !$('#fsLayer').classList.contains('quiet');
    setQuiet(enabled);
    localStorage.setItem('dlpromo_quiet',JSON.stringify(enabled));
  };
  // 恢复会话
  $('#btnResume').addEventListener('click', () => {
    closeModal('resumeModal');
    if (pendingQuit() && S.opts.requireReason && focusInProgress()) { showBackModal(); return; }
    startTimer();
    toast('已继续计时','ok');
  });
  $('#btnDiscard').addEventListener('click', () => {
    closeModal('resumeModal');
    localStorage.removeItem(PENDING_QUIT_KEY);
    resetTimer();
  });
  // 切出回来：保存理由并继续（必填理由，不可跳过/关闭）
  $('#btnBackFocus').addEventListener('click', saveBackReason);
  // 切出 chip：点击打开记录管理
  $('#quitLogOpen').addEventListener('click', () => openQuitLogs(''));
  $('#quitRefresh').onclick=()=>loadQuitList();
  $('#quitMore').onclick=()=>loadQuitList(true);
  // 退出按钮（黑屏关机）
  $('#btnQuit').addEventListener('click', doQuit);
  // 删除切出记录确认
  $('#delQuitCancel').addEventListener('click', () => closeModal('delQuitModal'));
  $('#delQuitConfirm').addEventListener('click', async () => {
    const id = window._delQuitId;
    const reason = $('#delQuitReason').value.trim();
    if (!reason) { $('#delQuitReason').focus(); toast('请填写删除理由','warn'); return; }
    $('#delQuitConfirm').disabled=true;
    const r = await api('/api/quit_logs/'+id, { method:'DELETE', body:{ reason } });
    $('#delQuitConfirm').disabled=false;
    if (r.ok) { closeModal('delQuitModal'); toast('已删除','ok'); refreshAll(); loadQuitList(); }
    else toast(r.error||'删除失败','err');
  });
  // 切出热力图刷新
  $('#quitHmRefresh').addEventListener('click', renderQuitHeatmap);
}

// ---- 启动 ----
bindEvents();
initFeatures();

render();
document.addEventListener('DOMContentLoaded', () => {
  maybeResume(!!globalThis.dlAndroid);
  refreshAll();
  setInterval(() => { if (!document.hidden) refreshAll(); }, 300000);
});
