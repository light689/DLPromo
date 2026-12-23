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
let RECS = [];             // 已加载记录
let REC_TOTAL = 0;         // 服务器端记录总数
const REC_LIMIT = 100;     // 每页条数
let STATS = null;          // 统计缓存
let F = { kind:'all', date:'' };
let recordsRequest = 0;
let authExpired = false;    // 记录过滤器
let PENDING = null;        // 待结算信息
let editingId = null;      // 编辑中的记录 id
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
  S = {
    mode: 'focus',
    running: false,
    total: dur.focus*60,
    remain: dur.focus*60,
    endAt: 0,
    tickId: null,
    startedAt: null,
    acc: 0,               // 已累计的运行秒数（排除暂停）
    sessionId: null,
    segStart: null,       // 当前运行段的开始时间
    round: saved.round || 0,
    durations: dur,
    opts: opts,
  };
}
initState();

// ---- 持久化 ----
function saveSettings() {
  localStorage.setItem('tomato_settings', JSON.stringify({
    durations: S.durations, opts: S.opts, round: S.round
  }));
}

// 计时器快照：用于页面刷新/关闭后恢复
function saveTimerState() {
  if (!S.startedAt && !S.running && S.remain === S.total) {
    localStorage.removeItem(TIMER_KEY);
    return;
  }
  localStorage.setItem(TIMER_KEY, JSON.stringify({
    mode: S.mode, total: S.total, remain: S.remain, running: S.running,
    endAt: S.endAt, acc: S.acc, segStart: S.segStart, sessionId: S.sessionId,
    startedAt: S.startedAt ? S.startedAt.getTime() : null,
    round: S.round, task: $('#taskInput').value,
  }));
}

function maybeResume() {
  const raw = localStorage.getItem(TIMER_KEY);
  if (!raw) return;
  let snap;
  try { snap = JSON.parse(raw); } catch(e) { localStorage.removeItem(TIMER_KEY); return; }
  if (!snap || !snap.startedAt) return;
  const settled = readLocal(PENDING_KEY, []).find(record => record.session_id === snap.sessionId);
  if (settled) {
    S.round = snap.round || 0;
    afterRecord(settled.kind);
    return;
  }
  S.mode = snap.mode || 'focus';
  S.total = snap.total || S.durations[S.mode]*60;
  S.remain = snap.remain;
  S.acc = snap.acc || 0;
  S.sessionId = snap.sessionId || newSessionId();
  S.round = snap.round || 0;
  S.startedAt = new Date(snap.startedAt);
  S.endAt = snap.endAt || 0;
  $('#taskInput').value = snap.task || '';
  if (snap.running && snap.endAt) {
    const now = Date.now();
    S.remain = Math.max(0, Math.ceil((snap.endAt - now)/1000));
    // 旧快照未保存 segStart，可从运行段截止时间与剩余秒数推导。
    const segStart = snap.segStart ?? (snap.endAt - snap.remain*1000);
    S.acc = Math.min(S.total, S.acc + Math.max(0, (Math.min(now, snap.endAt) - segStart)/1000));
  }
  // Old snapshots without an accumulator only stored whole seconds.
  if (snap.acc == null) S.acc = Math.max(0,S.total-S.remain);
  if (S.remain > 0) S.remain = Math.ceil((S.total*1000-Math.round(S.acc*1000))/1000);
  saveSettings();
  saveTimerState();
  if (S.remain <= 0) {
    // 离开期间已到期：专注则自动入账，休息则直接重置
    if (S.mode === 'focus') { S.running = false; render(); autoSettleDone(); }
    else { S.mode = 'focus'; resetTimer(); }
    return;
  }
  const modeCN = S.mode==='focus' ? '专注' : S.mode==='short' ? '短休' : '长休';
  render();
  $('#resumeInfo').innerHTML = '模式 <b>'+modeCN+'</b> · 剩余 <b>'+String(Math.floor(S.remain/60)).padStart(2,'0')+':'+String(S.remain%60).padStart(2,'0')+'</b>'
    + (snap.task ? ' · 任务 <b>'+escapeHtml(snap.task)+'</b>' : '');
  openModal('resumeModal');
}

// ---- API 调用 ----
async function api(path, opts={}) {
  let res;
  try {
    res = await fetch(path, {
      method: opts.method || 'GET',
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch(e) {
    setNet(false);
    return { ok:false, error:'无法连接后端' };
  }
  authExpired = res.status === 401;
  setNet(true);
  const j = await res.json().catch(() => ({ ok:false, error:'响应解析失败' }));
  return j;
}

function setNet(ok) {
  const was = offline;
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
  const first = el.querySelector('input:not([readonly]),textarea,select') ||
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
  if (!S.opts.sound) return;
  beep(659, .52, 0, 'sine', .16);
  beep(830, .55, .18, 'sine', .14);
  beep(988, .84, .35, 'sine', .12);
}

// ---- 后台保活音频：极低音量定音让 AudioContext 保持活跃，切后台也能继续计时并响铃 ----
let keepaliveOsc = null;
function startKeepalive() {
  stopKeepalive();
  if (!S.opts.sound) return;
  try {
    const ctx = ac();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine'; osc.frequency.value = 180;
    g.gain.value = 0.006;                       // 几乎听不见的定音
    osc.connect(g); g.connect(ctx.destination);
    osc.start();
    keepaliveOsc = { osc, g };
  } catch(e) {}
}
function stopKeepalive() {
  if (!keepaliveOsc) return;
  try { keepaliveOsc.osc.stop(); } catch(e) {}
  try { keepaliveOsc.osc.disconnect(); keepaliveOsc.g.disconnect(); } catch(e) {}
  keepaliveOsc = null;
}

// ---- 系统媒体接口（Media Session）：锁屏/系统媒体栏常驻进度 + 播放控制 ----
function mediaSessionOK() {
  return 'mediaSession' in navigator && 'MediaMetadata' in window;
}
function updateMediaSession() {
  if (!mediaSessionOK()) return;
  const modeCN = S.mode==='focus' ? '专注' : S.mode==='short' ? '短休' : '长休';
  const m = Math.floor(S.remain/60), s = S.remain%60;
  try {
    if (!navigator.mediaSession.metadata) {
      navigator.mediaSession.setActionHandler('play', () => startTimer());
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
      title: 'DLPromo · '+modeCN,
      artist: 'DLPromo',
      album: pad(m)+':'+pad(s)+' 剩余 · '+(S.running ? '运行中' : '已暂停')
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
  return S && S.opts.notify && 'Notification' in window;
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
function notify(title, body) {
  if (!notifOK()) return;
  try { new Notification(title, { body, tag: 'pomo-event', requireInteraction: true }); } catch(e) {}
}

function progressText() {
  const m = Math.floor(S.remain/60), s = S.remain%60;
  const modeCN = S.mode==='focus' ? '专注' : S.mode==='short' ? '短休' : '长休';
  const state = S.running ? '运行中' : '已暂停';
  return state+' · '+pad(m)+':'+pad(s)+' 剩余 · '+modeCN;
}

// 进度通知：状态切换时弹一次（同 tag 覆盖），点击回到页面
function showProgressNotif() {
  if (!notifOK()) return;
  const modeCN = S.mode==='focus' ? '专注' : S.mode==='short' ? '短休' : '长休';
  try {
    const n = new Notification('DLPromo · '+modeCN, {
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
const MODES = {focus:'专注',short:'短休',long:'长休'};
function displayTime(el, text) {
  if (el.textContent === text && el.children.length) return;
  el.classList.toggle('hours', text.length > 5);
  // Keep each column stable. Only changed digits are inked in typewriter mode.
  if (el.children.length !== text.length) {
    el.replaceChildren(...Array.from(text, c => {
      const digit = document.createElement('span');
      digit.textContent = c;
      return digit;
    }));
  } else {
    Array.from(text).forEach((c,i) => {
      const digit = el.children[i];
      if (digit.textContent === c) return;
      digit.textContent = c;
      if (document.documentElement.dataset.clock === 'typewriter' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        digit.animate([{opacity:.55, transform:'translateY(0.045em)'},{opacity:1, transform:'none'}], {duration:155});
      }
    });
  }
  el.setAttribute('aria-label', Math.floor(S.remain/60)+' 分 '+(S.remain%60)+' 秒');
}
function render() {
  const time = pad(Math.floor(S.remain/60))+':'+pad(S.remain%60);
  const mode = MODES[S.mode], active = !!S.startedAt, rest = S.mode !== 'focus';
  const deadline = new Date(S.endAt);
  const status = S.running ? pad(deadline.getHours())+':'+pad(deadline.getMinutes())+' 结束' : '已暂停';
  document.body.dataset.mode = S.mode;
  document.body.classList.toggle('running', S.running);
  document.body.classList.toggle('session', active);
  document.body.style.setProperty('--elapsed', 100*(1-S.remain/S.total)+'%');
  document.title = active ? time+' · '+mode+' | DLPromo' : $('#viewTitle').textContent+' · DLPromo';
  displayTime($('#time'),time);
  if (fsActive && !window.examTimer?.renderFullscreen()) {
    displayTime($('#fsTime'),time);
    $('#fsSub').textContent = active && !S.running ? mode+'已暂停' : mode;
    $('#fsTask').textContent = rest ? '' : $('#taskInput').value.trim();
    $('#fsHint').textContent = S.running ? '点击暂停' : (active ? '点击继续' : '点击开始');
  }
  $('#timerStatus').hidden = !active;
  $('#timerStatus').textContent = status;
  $('#taskField').hidden = rest;
  $('#breakHint').hidden = !rest;
  $('#breakHint span').textContent = S.mode === 'short' ? '放松双眼，看看远处' : '起身活动一下，喝杯水';
  $('#taskInput').readOnly = active;
  $('#taskPick').hidden = active;
  $('#btnStart').hidden = S.running;
  $('#btnPause').hidden = !S.running;
  $('#btnStart span').textContent = (active ? '继续' : '开始')+mode;
  $('#btnEnd').hidden = !active && !rest;
  $('#btnEnd span').textContent = rest ? (active ? '结束休息' : '跳过休息') : '结束';
  $('#btnCustom').hidden = active || rest;
  $('#miniTimer').hidden = !active || ['home','focus'].includes(document.body.dataset.view);
  $('#miniTime').textContent = time;
  $('#miniMode').textContent = S.running ? mode+'中' : '已暂停';
  $('#miniToggle').setAttribute('aria-label',S.running ? '暂停' : '继续');
  $('#miniToggle use').setAttribute('href',S.running ? '#i-pause' : '#i-play');
  const every = Math.max(1,S.opts.longEvery);
  const count = S.round && (S.round % every || (S.mode === 'long' ? every : 0));
  $('#cycleLabel').textContent = count+' / '+every+' 个番茄';
  const dots = $('#cycleDots');
  if (dots.dataset.cycle !== count+'/'+every) {
    dots.dataset.cycle = count+'/'+every;
    dots.innerHTML = Array.from({length:every},(_,i) => '<i class="'+(i<count?'filled':'')+'"></i>').join('');
  }
  $('#durationSummary').textContent = '专注 '+S.durations.focus+' 分钟 · 短休 '+S.durations.short+' 分钟 · 每 '+every+' 轮长休 '+S.durations.long+' 分钟';
  for(const b of $$('#presets button[data-min],#modeTabs button')) {
    const isMode = !!b.dataset.mode;
    const chosen = isMode ? b.dataset.mode === S.mode : +b.dataset.min === S.durations.focus;
    b.classList.toggle('active',chosen);
    b.setAttribute('aria-pressed',String(chosen));
    b.disabled = active && (!isMode || !chosen);
    b.title = b.disabled ? '请先结束本轮计时' : '';
  }
}

// ---- 沉浸式全屏 ----
let fsActive = false;
let fsPrevious;
let localTimeUpdate;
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
  const el = document.documentElement;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  // The CSS layer also works on mobile browsers without the Fullscreen API.
  if (request && !document.fullscreenElement) {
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
});

// ---- 计时器控制 ----
function tick() {
  if (!S.running) return;
  const remain = Math.max(0, Math.ceil((S.endAt - Date.now())/1000));
  if (remain === S.remain && remain > 0) return;
  S.remain = remain;
  render();
  updateMediaSession();        // 系统媒体卡片实时刷新（不弹通知）；网页进度通知只在状态切换时弹一次
  if (S.remain <= 0) { onTimerEnd(); }
}

function startTimer() {
  if (S.running || exiting || (saving && S.startedAt)) return;
  window.examTimer?.pause();
  if (focusInProgress() && pendingQuit() && S.opts.requireReason) { showBackModal(); return; }
  if (S.remain <= 0) {
    S.total = S.durations[S.mode]*60;
    S.remain = S.total;
  }
  S.running = true;
  // S.remain is rounded for display only. Never round each pause into the deadline.
  S.segStart = Date.now();
  S.endAt = S.segStart + S.total*1000 - Math.round(S.acc*1000);
  if (!S.startedAt) S.startedAt = new Date(S.segStart);
  if (!S.sessionId) S.sessionId = newSessionId();
  S.tickId = setInterval(tick, 200);
  // 请求通知权限并常驻显示剩余进度
  if (notifEnabled() && Notification.permission === 'default') {
    Notification.requestPermission().then(p => { if (p === 'granted') maybeUpdateProgressNotif(true); });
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
  if (now >= S.endAt) { onTimerEnd(); return false; }
  S.remain = Math.min(S.total, Math.ceil((S.endAt - now)/1000));
  S.acc = Math.min(S.total, S.acc + Math.max(0, now-S.segStart)/1000);
  S.segStart = null;
  S.running = false;
  saveTimerState();
  render();
  syncWakeLock();
  stopKeepalive();
  maybeUpdateProgressNotif(true);          // 暂停：进度通知标记为「已暂停」
}

function resetTimer() {
  if (S.running) { clearInterval(S.tickId); S.tickId = null; S.running = false; }
  S.total = S.durations[S.mode]*60;
  S.remain = S.total;
  S.startedAt = null;
  S.sessionId = null;
  S.acc = 0;
  S.segStart = null;
  saveTimerState();
  render();
  syncWakeLock();
  stopKeepalive();
  closeProgressNotif();
  clearMediaSession();
}

function switchMode(mode) {
  if (mode === S.mode || S.startedAt || saving) return;
  S.mode = mode;
  resetTimer();
}

// 实际已专注的秒数（排除暂停时间）
function actualElapsedSeconds() {
  let s = S.acc || 0;
  if (S.running && S.segStart) s += (Date.now() - S.segStart)/1000;
  return s;
}

// ---- 计时结束 ----
function onTimerEnd() {
  clearInterval(S.tickId); S.tickId = null;
  S.running = false; S.remain = 0; S.acc = S.total; S.segStart = null;
  saveTimerState();
  render();
  syncWakeLock();
  stopKeepalive();
  closeProgressNotif();                    // 常驻进度通知结束，改由事件通知提示结果
  clearMediaSession();
  if (S.mode === 'focus') {
    playWhistle();
    notify('番茄结束', '本轮 '+S.durations.focus+' 分钟已完成，自动入账');
    // 横屏全屏 + 开启自动休息：保持全屏直接接休息，不退回竖屏
    if (!(fsActive && S.opts.autoShort)) closeFS();
    autoSettleDone();
  } else {
    playWhistle();
    notify('休息结束', '准备开始下一轮专注');
    // 横屏全屏 + 开启自动专注：保持全屏直接接专注，不退回竖屏
    if (!(fsActive && S.opts.autoFocus)) closeFS();
    S.mode = 'focus'; resetTimer();
    if (S.opts.autoFocus) startTimer();
  }
}

// 专注自然结束：自动入账并跳转休息
function autoSettleDone() {
  const planned = S.durations.focus;
  saveRecord('done', planned, planned, '');
}

function endSession() {
  if (saving) return;
  if (S.running && pauseTimer() === false) return;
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
  const planned = S.durations.focus;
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
  $('#abReason').value = '';
  openModal('abandonModal');
}

// ---- 离线写入队列 ----
function queueRecord(payload) {
  const q = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
  const index = q.findIndex(record => record.session_id === payload.session_id);
  if (index >= 0) q[index] = payload;
  else q.push(payload);
  localStorage.setItem(PENDING_KEY, JSON.stringify(q));
  updateSyncStatus();
  renderRecords();
}

function flushQueue() {
  if (flushing) return flushing;
  const run = async () => {
    // 先持久化旧队列的 ID，确保失败后重试使用同一个幂等键。
    const queue = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    if (!queue.length) return;
    for (const payload of queue) {
      if (!payload.session_id) payload.session_id = newSessionId();
    }
    localStorage.setItem(PENDING_KEY, JSON.stringify(queue));
    let synced = false;
    for (const payload of queue) {
      const result = await api('/api/records', { method:'POST', body:payload });
      if (!result?.ok) { syncError = result?.error || '同步暂未完成'; continue; }
      syncError = '';
      // 重新读取，保留上传期间新加入的记录。
      const rest = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]')
        .filter(p => p.session_id !== payload.session_id);
      if (rest.length) localStorage.setItem(PENDING_KEY, JSON.stringify(rest));
      else localStorage.removeItem(PENDING_KEY);
      synced = true;
      updateSyncStatus();
    }
    if (synced) {
      toast('离线记录已同步','ok');
      await Promise.all([loadRecords(), loadStats(), loadTasks()]);
    }
  };
  flushing = run().finally(() => { flushing = null; updateSyncStatus(); });
  updateSyncStatus();
  return flushing;
}

async function saveRecord(kind, planned, actual, reason) {
  if (saving) return;
  saving = true;
  try {
    // Delayed background callbacks still belong to the original finish date.
    const end = kind==='done' && S.endAt ? new Date(Math.min(S.endAt,Date.now())) : new Date();
    const start = S.startedAt || end;
    if (!S.sessionId) S.sessionId = newSessionId();
    const payload = {
      session_id: S.sessionId,
      kind, task: $('#taskInput').value.trim(),
      planned_minutes: planned, actual_minutes: actual, reason,
      start_at: fmtDT(start), end_at: fmtDT(end)
    };
    closeModal('endModal');
    closeModal('abandonModal');
    // 发请求前先持久化，关闭页面或响应丢失后仍能安全重试。
    queueRecord(payload);
    const res = await api('/api/records', { method:'POST', body: payload });
    if (res && res.ok) {
      const rest = readLocal(PENDING_KEY, []).filter(record => record.session_id !== payload.session_id);
      if (rest.length) localStorage.setItem(PENDING_KEY, JSON.stringify(rest));
      else localStorage.removeItem(PENDING_KEY);
      updateSyncStatus();
      if (kind === 'abandon') {
        toast('已记录放弃（'+actual+' 分钟，不计入总时长）','warn');
      } else {
        toast('已入账 '+planned+' 分钟专注','ok');
      }
      afterRecord(kind);
      refreshAll();
    } else if (res && (res.error === '无法连接后端' || res.error === '请先登录')) {
      // 离线：入队，联网后自动同步
      afterRecord(kind);
      toast('已离线暂存，联网后自动同步','warn');
    } else {
      toast('保存失败：'+(res&&res.error||'网络错误'),'err');
    }
  } catch (error) {
    toast('本机保存失败，请检查浏览器存储空间后重试','err');
  } finally {
    saving = false;
  }
}

function afterRecord(kind) {
  S.startedAt = null;
  S.sessionId = null;
  S.acc = 0;
  S.segStart = null;
  if (kind !== 'abandon') S.round++;
  const every = Math.max(1, S.opts.longEvery||4);
  const isLong = S.round>0 && S.round%every===0;
  S.mode = kind==='abandon' ? 'short' : (isLong ? 'long' : 'short');
  S.total = S.durations[S.mode]*60;
  S.remain = S.total;
  saveSettings();
  saveTimerState();
  render();
  if (kind !== 'abandon' && S.opts.autoShort) startTimer();
}

// ---- 数据刷新 ----
async function refreshAll() {
  await Promise.all([loadRecords(), loadStats(), renderQuitHeatmap(), loadFeatures()]);
  updateTaskList();
  render();
  await Promise.all([flushQueue(), flushAuxQueue()]);
}

function matchesRecord(row) {
  return (F.kind==='all' || F.kind === row.kind) && (!F.date || row.end_at.startsWith(F.date));
}
async function loadRecords(append = false) {
  const request = ++recordsRequest;
  const {kind,date} = F;
  const more = $('#btnLoadMore');
  more.disabled = true;
  const params = new URLSearchParams({limit:REC_LIMIT,offset:append ? RECS.length : 0});
  if (kind !== 'all') params.set('kind',kind);
  if (date) {
    params.set('from',date+' 00:00:00');
    params.set('to',date+' 23:59:59');
  }
  const j = await api('/api/records?'+params);
  // A quick change of tab/date must never mix records or poison the offline cache.
  if (request !== recordsRequest) return;
  more.disabled = false;
  if (j.ok) {
    REC_TOTAL = j.total;
    RECS = append ? RECS.concat(j.data) : j.data;
    if (!date) {
      localStorage.setItem('pomo_recs_'+kind, JSON.stringify(RECS.slice(0,REC_LIMIT)));
      localStorage.setItem('pomo_total_'+kind,String(REC_TOTAL));
      if (kind==='all') localStorage.setItem('pomo_recs', JSON.stringify(RECS.slice(0,REC_LIMIT)));
    }
    more.hidden = RECS.length >= REC_TOTAL;
  } else {
    RECS = readLocal('pomo_recs_'+kind,readLocal('pomo_recs',[])).filter(matchesRecord);
    REC_TOTAL = RECS.length;
    more.hidden = true;
  }
  renderRecords();
  document.dispatchEvent(new Event('deskupdate'));
}
let statsRequest = 0;
async function loadStats() {
  const request = ++statsRequest;
  const tzo = new Date().getTimezoneOffset();
  const j = await api('/api/stats?days=365&tz_offset='+(-tzo));
  if (request !== statsRequest) return;
  if (j.ok) {
    STATS = j.data;
    localStorage.setItem('pomo_stats', JSON.stringify(STATS));
  } else {
    try { STATS = JSON.parse(localStorage.getItem('pomo_stats')||'null'); } catch(e) { STATS=null; }
  }
  renderStats();
  document.dispatchEvent(new Event("deskupdate"));
  renderHeatmap();
}

// ---- 渲染记录 ----
function renderRecords() {
  const tbody = $('#recBody');
  const queued = readLocal(PENDING_KEY, []).filter(matchesRecord);
  $('#recEmpty').hidden = !!(RECS.length || queued.length);
  $('#recEmpty').textContent = F.date || F.kind!=='all' ? '没有符合筛选条件的记录' : '完成一次专注后，记录会出现在这里';
  $('#recCount').textContent = (offline ? '本机缓存 ' : '共 ')+REC_TOTAL+' 条'+(queued.length?' · '+queued.length+' 条待同步':'');
  function row(r,local) {
    const d = r.end_at.slice(0,10).replace(/-/g,'/');
    const t = r.start_at.slice(11,16)+'–'+r.end_at.slice(11,16);
    const reason = r.reason ? '<span class="rec-reason" title="'+escapeHtml(r.reason)+'">'+escapeHtml(r.reason)+'</span>' : '';
    return '<tr data-id="'+(local ? '' : r.id)+'">'
      +'<td class="c-date">'+d+'<span class="c-time">'+t+'</span></td>'
      +'<td><span class="bd bd-'+r.kind+'">'+KIND_CN[r.kind]+'</span></td>'
      +'<td class="c-task">'+escapeHtml(r.task||'未命名专注')+'</td>'
      +'<td class="c-min">计划 '+r.planned_minutes+' / 实际 '+r.actual_minutes+' 分</td>'
      +'<td class="c-reason">'+reason+'</td>'
      +'<td class="c-act">'+(local?'待同步':'<button class="btn btn-sm" data-act="edit">编辑</button> <button class="btn btn-sm danger" data-act="del">删除</button>')+'</td></tr>';
  }
  tbody.innerHTML = queued.map(r=>row(r,true)).join('')+RECS.map(r=>row(r,false)).join('');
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
  $('#dayRecords').dataset.date=ds;
  $('#dayBody').textContent = '正在读取记录…';
  openModal('dayModal');
  const j=await api('/api/records?'+params);
  if (request!==dayRequest) return;
  const recs = j.ok ? j.data : readLocal('pomo_recs',[]).filter(r=>r.end_at.startsWith(ds));
  const min = STATS?.daily.find(d => d.date===ds);
  $('#dayTitle').textContent = ds+' · '+fmtHM(dayMinutes(min));
  $('#dayBody').innerHTML = (!j.ok ? '<p class="feature-note">当前仅显示本机缓存。</p>' : '') + (recs.length ? recs.map(r => {
    const time = r.start_at.slice(11,16)+'–'+r.end_at.slice(11,16);
    const n=metric==='actual' ? r.actual_minutes : r.kind==='abandon' ? 0 : r.planned_minutes;
    return '<div class="day-row"><span class="bd bd-'+r.kind+'">'+KIND_CN[r.kind]+'</span>'
      +'<span class="day-task">'+escapeHtml(r.task||'未命名专注')+'</span><span>'+time+'</span><b>'+n+' 分</b></div>';
  }).join('') : '<div class="empty">当天没有专注记录</div>');
}

// ---- 编辑记录 ----
function openEdit(rec) {
  editingId = rec.id;
  $('#eKind').value = rec.kind;
  $('#ePlanned').value = rec.planned_minutes;
  $('#eActual').value = rec.actual_minutes;
  $('#eTask').value = rec.task;
  $('#eReason').value = rec.reason;
  $('#eStart').value = rec.start_at.slice(0,16).replace(' ','T');
  $('#eEnd').value = rec.end_at.slice(0,16).replace(' ','T');
  syncActualField();
  openModal('editModal');
}

function syncActualField() {
  // 两种口径独立，所有类型都允许修正实际投入。
  $('#eActual').disabled = false;
}

$('#eKind').addEventListener('change', syncActualField);


async function saveEdit() {
  const kind = $('#eKind').value;
  const planned = parseInt($('#ePlanned').value) || 0;
  const parsedActual = parseInt($('#eActual').value);
  const actual = Number.isNaN(parsedActual) ? planned : parsedActual;
  const task = $('#eTask').value.trim();
  const reason = $('#eReason').value.trim();
  const start = $('#eStart').value.replace('T',' ')+':00';
  const end = $('#eEnd').value.replace('T',' ')+':00';
  if (planned <= 0) { toast('计划时长必须大于 0','err'); return; }
  if (kind === 'abandon' && !reason) { toast('放弃记录必须填写原因','err'); return; }
  if (!start || !end) { toast('时间不能为空','err'); return; }
  const res = await api('/api/records/'+editingId, {
    method: 'PATCH',
    body: { kind, task, planned_minutes:planned, actual_minutes:actual, reason, start_at:start, end_at:end }
  });
  if (res.ok) {
    toast('已更新记录','ok');
    closeModal('editModal');
    refreshAll();
  } else {
    toast('更新失败：'+(res.error||'错误'),'err');
  }
}

async function deleteEdit() {
  if (!confirm('确认删除此记录？')) return;
  const res = await api('/api/records/'+editingId, { method:'DELETE' });
  if (res.ok) {
    toast('已删除记录','ok');
    closeModal('editModal');
    refreshAll();
  } else {
    toast('删除失败','err');
  }
}

// ---- 记录操作事件 ----
$('#recBody').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const tr = btn.closest('tr');
  const id = +tr.dataset.id;
  const rec = RECS.find(r => r.id===id);
  if (!rec) return;
  if (btn.dataset.act === 'edit') {
    openEdit(rec);
  } else if (btn.dataset.act === 'del') {
    if (btn.dataset.confirm) {
      const res = await api('/api/records/'+id, { method:'DELETE' });
      if (res.ok) { toast('已删除','ok'); refreshAll(); }
      else { toast('删除失败','err'); }
    } else {
      btn.dataset.confirm = '1';
      btn.textContent = '确认?';
      setTimeout(() => { delete btn.dataset.confirm; btn.textContent='删除'; }, 2500);
    }
  }
});

// ---- 筛选 ----
function applyRecordFilters() {
  RECS=[]; REC_TOTAL=0;
  $('#clearDate').hidden=!F.date;
  $('#recBody').replaceChildren();
  $('#recEmpty').hidden=false;
  $('#recEmpty').textContent='正在读取…';
  $('#recCount').textContent='';
  $('#btnLoadMore').hidden=true;
  for (const button of $$('#filters button')) {
    const selected = button.dataset.kind === F.kind;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-pressed',String(selected));
  }
  loadRecords();
}
$$('#filters button').forEach(b => {
  b.onclick = () => { F.kind=b.dataset.kind; applyRecordFilters(); };
});
$('#recordDate').onchange = e => { F.date=e.target.value; applyRecordFilters(); };
$('#clearDate').onclick = () => { F.date=$('#recordDate').value=''; applyRecordFilters(); };
$('#btnLoadMore').onclick = () => loadRecords(true);

// ---- 导出 ----
$('#btnExportJson').addEventListener('click', () => window.open('/api/export?format=json'));
$('#btnExportCsv').addEventListener('click', () => window.open('/api/export?format=csv'));

// ---- 快捷键 ----
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || e.repeat || dialogs.length || exiting) return;
  if (fsActive && e.key === 'Escape') { closeFS(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
  if (window.examTimer?.handleKey(e)) return;
  if (e.code === 'Space' && !e.target.closest('button,a')) { e.preventDefault(); S.running ? pauseTimer() : startTimer(); }
  if (e.key.toLowerCase() === 'e' && S.startedAt) endSession();
  if (e.key.toLowerCase() === 'f') fsActive ? closeFS() : openFS();
});

// ---- 任务列表 ----
function updateTaskList() {
  const tasks = [...new Set([...taskView().map(r => r.name), ...RECS.map(r => r.task)].filter(Boolean))].slice(0,100);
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
  return v ? v.slice(0,10)+'T'+v.slice(11,16) : '';
}
function dtFromLocal(v) {  // datetime-local value -> "YYYY-MM-DD HH:MM:00"
  if (!v) return '';
  const r = v.replace('T',' ');
  return r.length===16 ? r+':00' : r;
}

function focusInProgress() {
  return S && S.mode === 'focus' && S.startedAt;
}

// 页面切出（hidden）时调用
function onPageHidden() {
  if (exiting) return;
  if (!focusInProgress() || !S.running || !S.opts.pauseHidden) return;
  if (Date.now() >= S.endAt) { tick(); return; }
  if (pauseTimer() === false) return;
  // 理由尚未填写期间，本次切出不重复跟踪（避免待填理由堆积）；时间上不做冷却
  if (!localStorage.getItem(PENDING_QUIT_KEY)) {
    const t = quitLocalNow();
    const event = {event_id:newSessionId(), quit_at:t, reason:''};
    if (S.opts.requireReason !== false) localStorage.setItem(PENDING_QUIT_KEY, JSON.stringify(event));
    queueAux('quit',event);
    try {
      const payload = JSON.stringify(event);
      if (navigator.sendBeacon) {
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
  $('#backDesc').textContent = '本轮剩余 '+pad(Math.floor(S.remain/60))+':'+pad(S.remain%60)+'，保存理由后继续计时。';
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
    } else queueAux('quit',{event_id:newSessionId(),quit_at:event.quit_at,reason});
  } else queueAux('quit',{...event,reason});
  localStorage.removeItem(PENDING_QUIT_KEY);
  closeModal('backModal');
  if (focusInProgress() && !S.running) startTimer();
  toast('已保存中断理由','ok');
  await flushAuxQueue();
}

// ---- Screen Wake Lock（专注时屏幕常亮） ----
async function requestWakeLock() {
  if (!('wakeLock' in navigator) || wakeLock) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch(e) { wakeLock = null; }
}
function releaseWakeLock() {
  if (wakeLock) { try { wakeLock.release(); } catch(e) {} wakeLock = null; }
}
function syncWakeLock() {
  if (S?.opts.wake && ((S.mode === 'focus' && S.running) || window.examTimer?.running) && !document.hidden) requestWakeLock();
  else releaseWakeLock();
}

// ---- 退出功能（黑屏关机，不记录切出） ----
function doQuit() {
  exiting = true;
  window.examTimer?.pause();
  stopAmbience();
  if (S && S.running) pauseTimer();
  releaseWakeLock();
  localStorage.removeItem(PENDING_QUIT_KEY);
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
  if (j.ok) localStorage.setItem('pomo_quits',JSON.stringify(items));
  const sum = items.reduce((n,d)=>n+d.quit_count,0);
  drawCalendar($('#quitHmCols'),items,true);
  $('#quitHmInfo').textContent = items.length ? items.length+' 天 · 合计中断 '+sum+' 次' : '暂无缓存';
  const today = items.at(-1);
  $('#chipQuit').textContent = today && today.date===fmtDate(new Date()) ? today.quit_count+' 次' : '—';
}

let quitDate = '', quitListRequest = 0;
function openQuitLogs(date) {
  quitDate = date;
  $('#quitHint').textContent = '正在读取记录…';
  $('#quitList').replaceChildren();
  openModal('quitModal');
  loadQuitList();
}
async function loadQuitList() {
  const id = ++quitListRequest;
  const j = await api('/api/quit_logs?limit=200'+(quitDate?'&date='+quitDate:''));
  if (id !== quitListRequest) return;
  const box = $('#quitList');
  if (!j.ok) { $('#quitHint').textContent = '无法加载，联网后重试'; return; }
  const rows = j.data;
  $('#quitHint').textContent = (quitDate ? quitDate+' · ' : '')+(rows.length ? '共 '+j.total+' 条中断记录，可修改时间与理由。' : '没有中断记录。');
  box.innerHTML = rows.map(r => {
    const dt = fmtDTLocal(r.quit_at);
    return '<div class="quit-row" data-id="'+r.id+'">'
      +'<div class="quit-fields">'
      +'<input type="datetime-local" class="q-time" value="'+dt+'" aria-label="切出时间">'
      +'<input type="text" class="q-reason" maxlength="200" value="'+escapeHtml(r.reason)+'" placeholder="切出理由">'
      +'</div>'
      +'<div class="quit-acts">'
      +'<button class="btn btn-sm q-save">保存</button>'
      +'<button class="btn btn-sm btn-ghost danger q-del">删除</button>'
      +'</div>'
      +'</div>';
  }).join('');
  $$('.q-save', box).forEach(b => b.addEventListener('click', () => saveQuitRow(b)));
  $$('.q-del', box).forEach(b => b.addEventListener('click', () => delQuitRow(b)));
}

async function saveQuitRow(btn) {
  const row = btn.closest('.quit-row');
  const id = row.dataset.id;
  const quit_at = dtFromLocal($$('.q-time', row)[0].value);
  const reason = $$('.q-reason', row)[0].value.trim();
  const r = await api('/api/quit_logs/'+id, { method:'PATCH', body:{ quit_at, reason } });
  if (r.ok) { toast('已保存','ok'); refreshAll(); loadQuitList(); }
  else toast(r.error||'保存失败','err');
}

async function delQuitRow(btn) {
  const row = btn.closest('.quit-row');
  const id = row.dataset.id;
  // 打开删除理由模态框
  window._delQuitId = id;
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
window.addEventListener('pagehide', saveTimerState);

// 网络恢复时同步离线队列
window.addEventListener('online', refreshAll);

// ---- 设置事件绑定 ----
function bindEvents() {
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
    $('#cuFocus').value = S.durations.focus;
    $('#cuShort').value = S.durations.short;
    $('#cuLong').value = S.durations.long;
    $('#cuLongEvery').value = S.opts.longEvery;
    selectPreset();
    openModal('customModal');
  };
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
        if (key === 'notify') {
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
  // 编辑保存
  $('#eSave').addEventListener('click', saveEdit);
  $('#eCancel').addEventListener('click', () => closeModal('editModal'));
  $('#eDelete').addEventListener('click', deleteEdit);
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
    localStorage.removeItem(TIMER_KEY);
    localStorage.removeItem(PENDING_QUIT_KEY);
    resetTimer();
  });
  // 切出回来：保存理由并继续（必填理由，不可跳过/关闭）
  $('#btnBackFocus').addEventListener('click', saveBackReason);
  // 切出 chip：点击打开记录管理
  $('#quitLogOpen').addEventListener('click', () => openQuitLogs(''));
  $('#quitRefresh').addEventListener('click', loadQuitList);
  // 退出按钮（黑屏关机）
  $('#btnQuit').addEventListener('click', doQuit);
  // 删除切出记录确认
  $('#delQuitCancel').addEventListener('click', () => closeModal('delQuitModal'));
  $('#delQuitConfirm').addEventListener('click', async () => {
    const id = window._delQuitId;
    const reason = $('#delQuitReason').value.trim();
    if (!reason) { $('#delQuitReason').focus(); toast('请填写删除理由','warn'); return; }
    const r = await api('/api/quit_logs/'+id, { method:'DELETE', body:{ reason } });
    closeModal('delQuitModal');
    if (r.ok) { toast('已删除','ok'); refreshAll(); loadQuitList(); }
    else toast(r.error||'删除失败','err');
  });
  // 切出热力图刷新
  $('#quitHmRefresh').addEventListener('click', renderQuitHeatmap);
}

// ---- 启动 ----
bindEvents();
initFeatures();

render();
maybeResume();
// 恢复会话时若计时仍在运行，重启后台音频保活并常驻显示进度
if (S.running) {
  startKeepalive();
  maybeUpdateProgressNotif(true);
}
refreshAll();
// 每 5 分钟自动刷新（后台静默）
setInterval(() => { if (!document.hidden) refreshAll(); }, 300000);
