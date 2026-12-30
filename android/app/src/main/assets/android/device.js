// The same DOM, timer and queues as the web client. Only device operations
// cross the origin-restricted message channel.
(() => {
  'use strict';
  const host = window.dlAndroid;
  const {request, send, local} = host;
  let lastState = '', initialized = false, granted = false, denied = false;

  function update(force = false) {
    if (!initialized) return;
    const notify = S.opts.notify && granted;
    const guard = host.focusOverlay && S.running && !timing.isBreak(S.mode);
    const timer = !exiting && S.startedAt && (notify || guard) && (!S.total || S.remain > 0) ? {
      id:S.sessionId, mode:S.mode, running:S.running, sound:S.opts.sound,
      start:S.running ? S.segStart - Math.round(S.acc * 1000) : 0, end:S.endAt,
      work:S.timers.work, rest:S.timers.rest, rounds:S.timers.rounds, reminder:S.timers.reminder,
      paused:S.running ? '' : clockProgress()
    } : null;
    const state = {timer:notify ? timer : null, focus:guard ? timer : null, color:$('meta[name=theme-color]').content,
      fullscreen:fsActive || exiting, awake:wantsWakeLock()};
    const serialized = JSON.stringify(state);
    if (!force && serialized === lastState) return;
    lastState = serialized;
    send('state', state);
  }

  function preference(parent, id, title, iconName = 'next') {
    const button = document.createElement('button');
    button.id = id;
    button.className = 'pref';
    button.innerHTML = title + icon(iconName);
    parent.append(button);
    return button;
  }

  const reminders = $('#optNotify').closest('section');
  const pauseOption = $('#optPauseHidden').closest('label');
  pauseOption.insertAdjacentHTML('beforebegin',
    '<label class="pref">专注遮罩<input type="checkbox" id="optFocusOverlay" disabled aria-describedby="guardHint"></label>' +
    '<p class="feature-note" id="guardHint" role="status"></p>');
  const focusOverlay = $('#optFocusOverlay');
  const guardHint = $('#guardHint');
  const restore = preference(reminders, 'legacyRestore', '恢复旧版受限应用');
  const release = preference($('#focusHint').parentElement, 'overlayRelease', '关闭专注遮罩');
  release.hidden = restore.hidden = true;
  focusOverlay.onchange = () => {
    focusOverlay.disabled = true;
    send('guard', {enabled:focusOverlay.checked});
  };
  release.onclick = () => send('guard', {enabled:false});
  restore.onclick = () => {
    restore.disabled = true;
    guardHint.textContent = '正在检查旧版限制…';
    send('recover');
  };
  host.guardStatus = status => {
    const changed = host.focusOverlay !== !!status.enabled;
    host.focusOverlay = !!status.enabled;
    focusOverlay.disabled = false;
    focusOverlay.checked = host.focusOverlay;
    restore.hidden = !status.retry;
    restore.disabled = !!status.checking;
    release.hidden = !host.focusOverlay;
    guardHint.textContent = status.message || (host.focusOverlay ?
      '专注时打开其他应用会显示遮罩，点击“返回 DLPromo”即可继续专注。桌面、电话和设置仍可使用。' :
      '通过悬浮窗遮住其他应用，不影响它们运行。需要悬浮窗和使用情况访问权限。');
    if (changed) {
      document.dispatchEvent(new Event('focusguardchange'));
      update();
    }
    if ((status.retry || (changed && !host.focusOverlay)) && status.message && !status.checking) toast(status.message, 'warn');
  };
  window.addEventListener('pagehide', () => { if (host.focusOverlay) send('clearGuard'); });

  const notificationSettings = preference(reminders, 'notificationSettings', '系统通知设置');
  const alarmSettings = preference(reminders, 'alarmSettings', '允许准时提醒');
  const hint = document.createElement('p');
  hint.className = 'feature-note';
  reminders.append(hint);
  notificationSettings.onclick = () => send('settings');
  alarmSettings.onclick = () => send('settings', {exact:true});
  alarmSettings.hidden = notificationSettings.hidden = hint.hidden = true;

  async function permissions() {
    const status = await request('permissions');
    granted = !!status.notify;
    if (status.guard) host.guardStatus(status.guard);
    host.hasAlerts = granted && S.opts.notify;
    notificationSettings.hidden = !S.opts.notify && !denied;
    alarmSettings.hidden = !host.hasAlerts || status.exact;
    hint.hidden = notificationSettings.hidden;
    hint.textContent = !granted ? '请在系统设置中允许 DLPromo 发送通知。' :
      !status.exact ? '系统可能推迟锁屏提醒。可在“闹钟和提醒”中允许准时提醒。' :
      '开启后，通知栏显示计时进度。点击暂停或继续会返回应用。';
    update(true);
  }

  host.notifications = async enabled => {
    denied = enabled && !await request('request');
    if (denied) {
      S.opts.notify = $('#optNotify').checked = false;
      saveSettings();
      toast('未获得通知权限，可在系统设置中开启','warn');
    }
    await permissions();
  };
  host.update = update;
  document.addEventListener('appearancechange', () => update());
  document.addEventListener('visibilitychange', () => update());
  $('#btnQuit').addEventListener('click', () => update());

  host.back = () => {
    if (host.loggingOut) return 'handled';
    if (exiting) return 'finish';
    const dialog = dialogs.at(-1)?.el;
    if (dialog) {
      if (!dialog.dataset.locked) closeModal(dialog.id);
      return 'handled';
    }
    if (fsActive) { closeFS(); return 'handled'; }
    return 'leave';
  };
  host.control = (id, pause) => {
    if (exiting || !id || id !== S.sessionId) return;
    if (pause) pauseTimer();
    else if (dialogs.at(-1)?.el.id === 'resumeModal') $('#btnResume').click();
    else if (!dialogs.length) startTimer();
    else toast('请先处理当前对话框','warn');
  };
  host.hide = () => {
    if (!visibilityHidden) {
      visibilityHidden = true;
      onPageHidden();
      window.examTimer.pause();
    }
    update();
  };
  host.resume = () => {
    if (exiting) return;
    if (!document.hidden && visibilityHidden) {
      visibilityHidden = false;
      onPageVisible();
    }
    permissions();
  };

  // Keep both the native buffers and the channel messages small. The file
  // is closed before a restore may replace settings and reload the document.
  host.save = async (name, blob, query) => {
    try {
      let status = await request('create', {name, query});
      if (status === 'cancel') return false;
      if (blob && status === 'ready') {
        const step = 144 * 1024;
        for (let offset = 0; offset < blob.size || !offset; offset += step) {
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = reject;
            reader.readAsDataURL(blob.slice(offset, offset + step));
          });
          status = await request('chunk', {data, last:offset + step >= blob.size});
          if (status !== 'ready') break;
        }
      }
      if (status !== 'saved') throw new Error();
      toast('已保存 ' + name);
      return true;
    } catch {
      send('abort');
      toast('保存失败，请检查可用空间和保存位置','err');
      return false;
    }
  };

  const sync = $('#syncSettings');
  const details = $('#offlineReady').nextElementSibling;
  const change = preference(sync, 'changeProfile', local ? '连接云端' : '切换到本机');
  function canSwitch() {
    if (S.startedAt || saving || window.examTimer.running) {
      toast('请先结束当前计时并暂停考试','warn');
      return false;
    }
    return true;
  }
  if (local) {
    $('h2', sync).textContent = '本机与云端';
    $('#btnSync').textContent = '刷新';
    $('#syncOpen').title = '本机与云端';
    $('#examSync').title = '刷新本机考试进度';
    $('#examSync').lastChild.textContent = '刷新进度';
    details.textContent = '当前数据仅保存在本机。可连接自己的 DLPromo 服务，在多台设备间同步。';
    $('[data-page=exams] .footnote').textContent = '离开应用、锁屏或切换考试时自动暂停。进度保存在本机，考试不计入番茄统计。';
    change.onclick = () => {
      if (!canSwitch()) return;
      $('#cloudError').hidden = true;
      openModal('cloudModal');
    };
    $('#cloudForm').onsubmit = async event => {
      event.preventDefault();
      if (!canSwitch()) return;
      const error = $('#cloudError');
      try {
        const url = new URL($('#cloudOrigin').value.trim());
        if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' ||
            url.search || url.hash || /(^|\.)androidplatform\.net\.?$/.test(url.hostname)) throw new Error();
        if (await request('profile', {origin:url.origin}) === false) throw new Error();
      } catch {
        error.textContent = '请输入 HTTPS 服务根地址，不含账号、路径或参数。';
        error.hidden = false;
      }
    };
  } else {
    $('#offlineReady').textContent = location.origin + ' · 离线资源已随应用安装';
    $('#offlineReady').style.overflowWrap = 'anywhere';
    change.onclick = () => {
      if (canSwitch() && confirm('云端登录状态和待同步内容会保留在此设备。切换到本机工作台？')) send('profile');
    };
    const logout = preference(sync, 'androidLogout', '注销账号', 'offline');
    logout.classList.add('danger');
    logout.onclick = async () => {
      if (!canSwitch()) return;
      const count = readLocal(PENDING_KEY,[]).length + readLocal(AUX_QUEUE_KEY,[]).length + window.examTimer.store.pending;
      if (!confirm((count ? '还有 ' + count + ' 项未同步。' : '') +
          '注销将清除当前服务的本机缓存和待同步数据，确定继续？')) return;
      host.loggingOut = true;
      $('#app').inert = true;
      logout.firstChild.textContent = '正在注销…';
      try {
        const result = await fetch('/logout',{method:'POST',mode:'same-origin',signal:AbortSignal.timeout(10000)});
        if (!result.ok || new URL(result.url).pathname !== '/login') throw new Error();
        exiting = true;
        localStorage.clear();
        send('profile');
      } catch {
        host.loggingOut = false;
        if (exiting) { location.replace('/login'); return; }
        $('#app').inert = false;
        logout.firstChild.textContent = '注销账号';
        toast('注销失败，请检查网络后重试','err');
      }
    };
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initialized = true;
    const previous = await request('ready');
    if (local && previous) $('#cloudOrigin').value = previous;
    await permissions();
  });
})();
