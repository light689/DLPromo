/* 双口径、任务进度、中断洞察与 PWA。与 app.js 共享计时与 API。 */
let TASKS = [];
let tasksDate = '';
let INSIGHTS = null;
let metric = localStorage.getItem('pomo_metric') === 'actual' ? 'actual' : 'credited';
const AUX_QUEUE_KEY = 'pomo_aux_queue';
let auxFlushing = null;
let syncError = '';
let installPrompt = null;

function readLocal(key, fallback) {
  try {
    const data=JSON.parse(localStorage.getItem(key));
    if (Array.isArray(fallback) && !Array.isArray(data)) return fallback;
    return data ?? fallback;
  }
  catch (_) { return fallback; }
}

// 可随时从服务器重建的缓存不应阻断计时与离线写入。
function cacheLocal(key, value) {
  try { localStorage.setItem(key,JSON.stringify(value)); }
  catch (_) { /* Storage quota exceeded, keep using this response in memory. */ }
}

// 磁盘将满时，只淘汰能重新拉取的统计缓存。待上传数据必须成功写入才可结束一轮。
function storeImportant(key, value) {
  const json=JSON.stringify(value);
  try { localStorage.setItem(key,json); }
  catch (error) {
    if (error.name!=='QuotaExceededError') throw error;
    for (const k of Object.keys(localStorage)) {
      if (/^(?:pomo_stats|pomo_quits|pomo_insights_\d+|dlpromo_focus_\d+)$/.test(k)) localStorage.removeItem(k);
    }
    localStorage.setItem(key,json);
  }
}

function syncExclusive(queue, run) {
  return globalThis.navigator?.locks ? navigator.locks.request('dlpromo-'+queue,run) : run();
}

function updateSyncStatus() {
  const box = $('#syncStatus');
  if (!box) return;
  const records = readLocal(PENDING_KEY, []);
  const extras = readLocal(AUX_QUEUE_KEY, []);
  const store = window.examTimer?.store;
  const count = records.length + extras.length + (store?.pending || 0);
  const busy = !!(flushing || auxFlushing || store?.syncing);
  const checkpoint = window.examTimer?.running && store.pending===count && !store.error;
  const local = globalThis.dlAndroid?.local;
  const hint = local ? (offline?'本机存储异常':count?'正在保存':'已存本机') :
    authExpired ? '登录已过期' : offline ? '离线' : busy ? '同步中' :
    checkpoint ? '自动同步中' : count ? count+' 项待同步' : store?.error ? '同步未完成' : '已同步';
  $('#netState').textContent = hint;
  const statusIcon = offline || authExpired ? '#i-offline' : local ? '#i-done' : '#i-cloud';
  $('#syncOpen use').setAttribute('href', statusIcon);
  $('#syncOpen').classList.toggle('pending',!!count || offline || authExpired);
  $('#syncWarning').hidden = !authExpired && !offline && !((count || store?.error) && !busy && !checkpoint);
  $('#relogin').hidden = !authExpired;
  $('#warningText').textContent = local ? (offline?'本机存储异常，请检查可用空间':hint+' · 查看保存状态') :
    authExpired ? '登录已过期，待同步记录保存在本机' :
    offline ? '当前离线 · '+(count ? count+' 项待同步' : '显示本机缓存') : hint+' · 查看同步状态';
  box.textContent = count && !local ? count+' 项已保存在本机，等待同步' : hint;
  if (syncError && count) box.textContent += ' · '+syncError;
  if (store?.error && !offline && !authExpired) box.textContent += ' · '+store.error;
  $('#btnSync').disabled = busy;
  if (store) {
    const message=local?(store.error || (offline?'请检查本机存储空间':'考试进度保存在本机')):
      authExpired?'登录后同步考试':offline?'当前离线，进度保存在本机':
      store.error || (window.examTimer.running?'每 15 秒同步，暂停时立即保存':
      store.syncing?'正在同步考试…':store.pending?store.pending+' 场考试待同步':
      store.lastSync ? '上次同步 '+fmtDT(new Date(store.lastSync)).slice(11,16) : '等待同步');
    if ($('#examStatus').textContent!==message) $('#examStatus').textContent=message;
    $('#examSync').disabled=store.syncing;
    $('.exam-transfer use').setAttribute('href',store.error ? '#i-offline' : statusIcon);
  }
}

function queueAux(kind, payload, method='POST') {
  const queue = readLocal(AUX_QUEUE_KEY, []);
  const key = kind === 'task' ? payload.name : payload.event_id;
  const existing = queue.find(item => item.kind === kind && item.key === key);
  if (kind === 'quit' && existing?.payload.reason && !payload.reason) return;
  const entry = {id:newSessionId(), kind, key, method, payload};
  const rest = queue.filter(item => !(item.kind === kind && item.key === key));
  rest.push(entry);
  try { storeImportant(AUX_QUEUE_KEY,rest); }
  catch (_) { toast('本机保存失败，请检查浏览器存储空间','err');return false; }
  syncError = '';
  updateSyncStatus();
  return true;
}

function flushAuxQueue(newEntry=false) {
  if (auxFlushing) return newEntry ? auxFlushing.then(()=>flushAuxQueue()) : auxFlushing;
  const run = async () => {
    const queue = readLocal(AUX_QUEUE_KEY, []);
    let synced = false;
    for (const item of queue) {
      const path = item.kind === 'task' ? '/api/tasks' : '/api/quit';
      const result = await api(path, {method:item.method, body:item.payload});
      if (!result.ok) {
        syncError = result.error || '同步暂未完成';
        if (result.retryable) break;
        continue;
      }
      const rest = readLocal(AUX_QUEUE_KEY, []).filter(entry => entry.id !== item.id);
      if (rest.length) localStorage.setItem(AUX_QUEUE_KEY, JSON.stringify(rest));
      else localStorage.removeItem(AUX_QUEUE_KEY);
      synced = true;
      updateSyncStatus();
    }
    if (synced) await Promise.all([loadFeatures(), renderQuitHeatmap()]);
  };
  auxFlushing = syncExclusive(AUX_QUEUE_KEY,run)
    .catch(()=>{ syncError='同步中断，请重试'; })
    .finally(() => { auxFlushing = null; updateSyncStatus(); });
  updateSyncStatus();
  return auxFlushing;
}

function pendingQuit() {
  const raw = localStorage.getItem(PENDING_QUIT_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); }
  catch (_) { return {quit_at:raw, legacy:true}; }
}

async function loadFeatures() {
  await Promise.all([loadTasks(), loadInsights()]);
}

let taskRequest=0;
async function loadTasks() {
  const request=++taskRequest;
  const result = await api('/api/tasks?tz_offset='+(-new Date().getTimezoneOffset()));
  if (request!==taskRequest) return;
  if (result.ok) {
    TASKS = result.data;
    tasksDate = result.date || '';
    cacheLocal('pomo_tasks',TASKS);
    cacheLocal('pomo_tasks_day',tasksDate);
  } else {
    TASKS = readLocal('pomo_tasks', []);
    tasksDate = readLocal('pomo_tasks_day','');
  }
  renderTaskMap();
}

let insightRequest=0;
async function loadInsights() {
  const request=++insightRequest;
  const days = $('#insightDays').value;
  const key = 'pomo_insights_'+days;
  const result = await api('/api/insights?days='+days+'&tz_offset='+(-new Date().getTimezoneOffset()));
  // 用户切换范围时，忽略旧请求迟到的结果。
  if (request!==insightRequest || $('#insightDays').value !== days) return;
  if (result.ok) {
    INSIGHTS = result.data;
    cacheLocal(key,INSIGHTS);
  } else INSIGHTS = readLocal(key, null);
  renderInsights();
}

function renderDualStats() {
  if (!STATS) return;
  $('#dualCredited').textContent = fmtHM(STATS.alltime_minutes || 0);
  $('#dualActual').textContent = fmtHM(STATS.alltime_actual_minutes || 0);
  $('#dualPeriods').innerHTML = [
    ['今日',STATS.today_minutes,STATS.today_actual_minutes],
    ['本周',STATS.week_minutes,STATS.week_actual_minutes],
    ['近30日均',STATS.avg30,STATS.avg30_actual]
  ].map(([label,credited,actual]) => '<div><b>'+label+'</b>计划 '+fmtHM(credited||0)+' / 实际 '+fmtHM(actual||0)+'</div>').join('');
  $$('[data-metric]').forEach(button => {
    button.classList.toggle('active',button.dataset.metric === metric);
    button.setAttribute('aria-pressed',String(button.dataset.metric===metric));
  });
}

function renderInsights() {
  const data = INSIGHTS;
  $('#insightReasons').innerHTML = '';
  $('#insightHours').innerHTML = '';
  $('#insightAdvice').textContent = '';
  if (!data) {
    $('#insightSummary').textContent = globalThis.dlAndroid?.local?'暂时无法读取本机数据，请稍后刷新。':
      '当前离线，尚无此范围的缓存。联网后可查看分析。';
    return;
  }
  $('#insightSummary').textContent = '近 '+data.days+' 天 · '+data.total+' 次中断 · 日均 '+data.average_per_day+' 次 · '+data.unlabelled+' 次未填写理由';
  $('#insightReasons').innerHTML = data.reasons.length
    ? data.reasons.map(row => '<div class="reason-row"><span>'+escapeHtml(row.reason)+'</span><b>'+row.count+' 次</b></div>').join('')
    : '<p class="feature-note">尚无理由记录。可开启返回后的理由提示，了解常见干扰。</p>';
  const max = Math.max(1,...data.hours.map(row => row.count));
  $('#insightHours').innerHTML = data.hours.map(row => '<div class="hour-column" title="'+row.hour+':00–'+row.hour+':59 · '+row.count+' 次"><div class="hour-bar" style="height:'+Math.max(2,row.count/max*75)+'px"></div><span class="hour-label">'+(row.hour%6===0 ? row.hour : '')+'</span></div>').join('');
  $('#insightHours').setAttribute('aria-label',data.hours.map(row => row.hour+'点 '+row.count+'次').join('，'));
  $('#insightAdvice').textContent = data.total
    ? '中断最集中在 '+data.peak_hour+':00–'+data.peak_hour+':59。可以尝试提前处理消息，或在这一时段安排短休。'
    : '这段时间没有记录到中断。保持适合自己的节奏。';
}

function taskView() {
  const tasks = new Map(TASKS.map(task => [task.name,{...task}]));
  for (const entry of readLocal(AUX_QUEUE_KEY, [])) {
    if (entry.kind !== 'task') continue;
    const task = tasks.get(entry.payload.name) || {name:entry.payload.name,completed_pomos:0,credited_minutes:0,actual_minutes:0,abandons:0};
    task.target_pomos = entry.method === 'DELETE' ? null : entry.payload.target_pomos;
    task.pending = true;
    tasks.set(task.name, task);
  }
  return [...tasks.values()];
}

let taskFilter='all';
function taskState(task) {
  if (!task.target_pomos) return 'none';
  return task.completed_pomos >= task.target_pomos ? 'done' : 'active';
}
function taskProgress(task) {
  const done=task.completed_pomos, target=task.target_pomos;
  const pending=task.pending?(globalThis.dlAndroid?.local?' · 待写入':' · 待同步'):'';
  return target ? done+' / '+target+' 个番茄'+pending : done+' 个番茄 · 无目标'+pending;
}
function renderTaskMap() {
  const query=$('#taskSearch').value.trim().toLocaleLowerCase();
  const tasks=taskView().filter(t=>(taskFilter==='all'||taskState(t)===taskFilter) && t.name.toLocaleLowerCase().includes(query));
  const rank={active:0,done:1,none:2};
  const order=$('#taskOrder').value;
  const byName=(a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true});
  const latest=(a,b)=>(b.last_at||'').localeCompare(a.last_at||'') || byName(a,b);
  if (order==='latest') tasks.sort(latest);
  else if (order==='time') tasks.sort((a,b)=>b.actual_minutes-a.actual_minutes || byName(a,b));
  else if (order==='name') tasks.sort(byName);
  else tasks.sort((a,b)=>rank[taskState(a)]-rank[taskState(b)] || latest(a,b));
  $('#taskSummary').textContent = tasks.length+' 项任务';
  const map=$('#taskMap');
  map.innerHTML=tasks.map(task=>{
    const state=taskState(task), target=task.target_pomos, done=task.completed_pomos;
    const name=escapeHtml(task.name);
    const progress=target?'<progress max="'+target+'" style="--cells:'+(target<=24?target:1)+'" value="'+Math.min(done,target)+'" aria-label="'+name+'完成进度"></progress>':'';
    const action=target?'修改目标':'设置目标';
    return '<article class="task-card '+state+'" data-task="'+name+'">'
      +'<div><h3><button data-task-action="records" title="查看记录" aria-label="'+name+' · 查看记录">'+name+icon('next')+'</button></h3>'
      +'<p class="task-detail">入账 '+fmtHM(task.credited_minutes)+' · 实际 '+fmtHM(task.actual_minutes)+' · 放弃 '+task.abandons+' 次</p></div>'
      +'<button class="task-progress" data-task-action="edit" aria-label="'+name+' · '+taskProgress(task)+' · '+action+'" title="'+action+'">'
      +'<span>'+(state==='done'?icon('done')+'已达标 · ':'')+(target?taskProgress(task):'设置目标')+icon('pencil')+'</span>'+progress+'</button>'
      +'<div class="task-actions"><button class="btn btn-sm" data-task-action="plan">'+icon('plan')+'安排今天</button>'
      +'<button class="btn btn-sm primary" data-task-action="focus">'+icon('play')+'去专注</button></div></article>';
  }).join('') || '<div class="empty"><img src="/static/still-life.svg" alt="" width="146" height="82"><p>'+(query?'没有匹配的任务':taskFilter==='all'?'为第一项任务设个番茄目标。':'这个分类暂无任务')+'</p></div>';
  updateTaskList();
  document.dispatchEvent(new Event('deskupdate'));
}

function editGoal(task) {
  const title = task ? '设置目标' : '添加任务';
  $('#taskFormTitle').textContent = title;
  $('#taskModal').setAttribute('aria-label',title);
  $('#goalName').value = task?.name || '';
  $('#goalName').readOnly = !!task;
  $('#goalTarget').value = task?.target_pomos || 4;
  $('#removeGoal').hidden=!task?.target_pomos;
  estimateGoal();
  openModal('taskModal');
}
function estimateGoal() {
  const n = Number($('#goalTarget').value);
  const task = taskView().find(t=>t.name===$('#goalName').value.trim());
  const left = Math.max(n-(task?.completed_pomos||0),0);
  $('#taskEstimate').textContent = !$('#goalTarget').checkValidity() ? '目标可设为 1 到 10000 个番茄' :
    (task ? '同名任务已有 '+task.completed_pomos+' 个番茄。' : '')+'按每轮 '+S.durations.focus+' 分钟，还需 '+fmtHM(left*S.durations.focus)+'。';
}
function filterTasks(value) {
  taskFilter = value;
  for(const b of $$('#taskFilters button')) {
    b.classList.toggle('active',b.dataset.filter===value);
    b.setAttribute('aria-pressed',String(b.dataset.filter===value));
  }
  renderTaskMap();
}
function chooseTask(name, start=false) {
  if (S.startedAt || saving) { toast('请先结束本轮计时，再切换任务','warn'); return; }
  if (timing.isBreak(S.mode)) switchMode('focus');
  $('#taskInput').value = name;
  localStorage.setItem('dlpromo_draft',name);
  if (start) startTimer();
  else { $('#taskInput').focus({preventScroll:true}); $('#taskInput').select(); }
}

async function saveTaskGoal(event) {
  event.preventDefault();
  const name = $('#goalName').value.trim();
  const target = Number($('#goalTarget').value);
  if (!name || name.length>200 || !Number.isInteger(target) || target<1 || target>10000) {
    toast('请填写任务名称与有效的预计番茄数','warn'); return;
  }
  if (!queueAux('task',{name,target_pomos:target},'PUT')) return;
  closeModal('taskModal');
  $('#taskSearch').value='';
  filterTasks('all');
  toast('已保存任务目标','ok');
  await flushAuxQueue(true);
}

function initFeatures() {
  const updatePause = () => {
    const guard = !!globalThis.dlAndroid?.rootFocus;
    const pause = !guard && S.opts.pauseHidden;
    $('#optPauseHidden').disabled=guard;
    $('#optPauseHidden').checked=pause;
    $('#optRequireReason').disabled=!pause;
    $('#interruptNote').textContent = guard ? 'ROOT 专注屏蔽开启时，返回桌面或锁屏会继续计时。关闭后恢复原中断设置。' : pause ?
      '番茄专注、正计时和间歇计时在切出或锁屏时暂停，轮间休息不记中断。独立倒计时继续运行。' :
      '离开页面时继续计时，不记录中断。设备休眠可能延迟提示，返回后会校准时间。';
    $('#focusHint').textContent = guard ? 'ROOT 专注屏蔽已开启。返回桌面时继续计时，暂停或结束后恢复应用。' :
      pause ? '离开应用会暂停专注并记录中断。独立倒计时在后台继续。' : '离开应用时继续计时。';
  };
  document.addEventListener('focusguardchange', updatePause);
  $('#optPauseHidden').addEventListener('change',updatePause);
  $('#optRequireReason').checked = S.opts.requireReason !== false;
  $('#optRequireReason').addEventListener('change', event => {
    S.opts.requireReason = event.target.checked;
    saveSettings();
  });
  updatePause();
  $('#taskSearch').oninput=renderTaskMap;
  const sort=$('#taskOrder');
  sort.value=readLocal('dlpromo_task_sort','status');
  if (!sort.value) sort.value='status';
  sort.onchange=()=>{ cacheLocal('dlpromo_task_sort',sort.value);renderTaskMap(); };
  $('#removeGoal').onclick=async()=>{
    const name=$('#goalName').value;
    if (!name || !confirm('移除「'+name+'」的目标？历史专注记录会保留。')) return;
    if (!queueAux('task',{name},'DELETE')) return;
    closeModal('taskModal');
    renderTaskMap();
    await flushAuxQueue(true);
  };
  $('#goalTarget').oninput=estimateGoal;
  $('#goalName').oninput=estimateGoal;
  $$('#taskFilters button').forEach(b=> b.onclick=()=>filterTasks(b.dataset.filter));
  $('#taskGoalForm').addEventListener('submit',saveTaskGoal);
  $('#taskMap').addEventListener('click',async event => {
    const button = event.target.closest('[data-task-action]');
    if (!button) return;
    const name = button.closest('[data-task]').dataset.task;
    const task = taskView().find(row => row.name === name);
    if (button.dataset.taskAction === 'focus') {
      if (S.startedAt || saving) { toast('请先结束本轮计时，再切换任务','warn'); return; }
      navigate('focus');
      chooseTask(name);
    } else if (button.dataset.taskAction === 'edit') {
      editGoal(task);
    } else if (button.dataset.taskAction === 'plan') {
      planner.open(name);
    } else if (button.dataset.taskAction === 'records') {
      showRecords({task:name});
    }
  });
  $('#insightDays').addEventListener('change',loadInsights);
  $$('[data-metric]').forEach(button => button.addEventListener('click',() => {
    metric = button.dataset.metric;
    localStorage.setItem('pomo_metric',metric);
    renderStats(); renderHeatmap(); focusReport.render();
    document.dispatchEvent(new Event('deskupdate'));
  }));
  $('#btnSync').addEventListener('click',async () => {
    syncError = '';
    await Promise.all([flushQueue(),flushAuxQueue()]);
    await refreshAll();
    const error=syncError || window.examTimer?.store.error;
    const local=globalThis.dlAndroid?.local;
    toast(offline ? (local?'请检查本机存储空间':'当前离线，联网后自动重试') : authExpired ? '请重新登录' :
      error || (local?'已刷新本机数据':'已刷新同步状态'), offline || authExpired || error ? 'warn' : 'ok');
  });
  window.addEventListener('offline',() => { if (!globalThis.dlAndroid?.local) setNet(false); });
  window.addEventListener('storage',event => {
    if ([PENDING_KEY,AUX_QUEUE_KEY].includes(event.key)) {
      updateSyncStatus(); renderTaskMap(); renderRecords();
    }
  });
  window.addEventListener('beforeinstallprompt',event => {
    event.preventDefault(); installPrompt = event; $('#btnInstall').hidden = false;
  });
  $('#btnInstall').addEventListener('click',async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    installPrompt = null; $('#btnInstall').hidden = true;
  });
  window.addEventListener('appinstalled',() => { $('#btnInstall').hidden = true; });
  updateSyncStatus();
  initOfflineApp();
}

async function initOfflineApp() {
  const label = $('#offlineReady');
  if (globalThis.dlAndroid) {
    label.textContent = '离线资源已随应用安装';
    return;
  }
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    label.textContent = '使用 HTTPS 或 localhost 可启用离线打开'; return;
  }
  try {
    let controlled = !!navigator.serviceWorker.controller;
    let pendingUpdate = false, reloading = false;
    const applyUpdate = () => {
      if (!pendingUpdate || reloading) return;
      if (S.running || S.startedAt || saving || exiting || window.examTimer?.running ||
          document.querySelector('.modal.open,input:focus,textarea:focus') || fsActive) {
        label.textContent = '新版已就绪 · 当前会话结束后自动更新';
        return;
      }
      reloading = true;
      saveTimerState();
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (controlled) { pendingUpdate = true; applyUpdate(); }
      controlled = true;
    });
    const registration = await navigator.serviceWorker.register('/sw.js', {updateViaCache: 'none'});
    const checkUpdate = () => registration.update().catch(() => {});
    checkUpdate();
    window.addEventListener('online', checkUpdate);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { checkUpdate(); applyUpdate(); }
    });
    setInterval(() => { if (!document.hidden) checkUpdate(); }, 300000);
    setInterval(applyUpdate, 1000);
    await navigator.serviceWorker.ready;
    label.textContent = '离线打开已就绪 · 可添加到主屏幕';
  } catch (_) { label.textContent = '离线资源未就绪，联网后重试'; }
}
