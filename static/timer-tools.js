/* 独立计时的预设、分段和结算。运行、暂停、恢复和离线入账复用主计时器。 */
const timerTools = (() => {
  const presets={
    countup:[0,15,30,60].map(reminder=>[reminder?reminder+' 分钟':'不提醒',{reminder}]),
    countdown:[1,5,10,30].map(minutes=>[minutes+' 分钟',{countdown:minutes*60}]),
    interval:[
      ['45 秒 / 15 秒',{work:45,rest:15,rounds:8}],
      ['10 分 / 2 分',{work:600,rest:120,rounds:4}],
      ['25 分 / 5 分',{work:1500,rest:300,rounds:4}],
      ['50 分 / 10 分',{work:3000,rest:600,rounds:2}],
    ],
  };
  const titles={countup:'正计时提醒',countdown:'倒计时时长',interval:'间歇计时'};
  const {format,splitTime}=timing;
  function updatePresets(box,settings,choose) {
    if (box.dataset.mode!==S.mode) {
      box.dataset.mode=S.mode;
      box.replaceChildren(...presets[S.mode].map(([name,values])=>{
        const b=document.createElement('button');
        b.type='button';
        b.textContent=name;
        if (values.rounds) {
          const rounds=document.createElement('small');
          rounds.textContent=values.rounds+' 轮';
          b.append(rounds);
        }
        b.onclick=()=>choose({...S.timers,...values});
        return b;
      }));
    }
    presets[S.mode].forEach(([,values],index)=>{
      const active=Object.entries(values).every(([k,v])=>settings[k]===v);
      const b=box.children[index];
      b.classList.toggle('active',active);
      b.setAttribute('aria-pressed',String(active));
      b.disabled=!!S.startedAt;
    });
  }

  function describe(t) {
    if (S.mode==='countup') return (t.reminder?'每 '+t.reminder+' 分钟提醒一次。':'已关闭定时提醒。')+'从零开始，按「分段」记录用时，计时不中断。';
    if (S.mode==='countdown') return '倒计时 '+format(t.countdown)+'，切到后台继续计时。到时提醒，可重新开始或保存为专注。';
    return '专注 '+format(t.work)+'，轮间休息 '+format(t.rest)+'，共 '+t.rounds+' 轮。全程 '+format(timing.duration('interval',null,t))+'，最后一轮结束后停止。';
  }

  function apply(t) {
    if (S.startedAt || saving || !timing.valid(t)) return;
    S.timers=t;
    saveSettings();
    resetTimer();
  }
  function readForm() {
    const val=id=>$('#'+id).valueAsNumber;
    return {
      reminder:val('reminder'),
      countdown:val('downHours')*3600+val('downMinutes')*60+val('downSeconds'),
      work:val('workMinutes')*60+val('workSeconds'),
      rest:val('restMinutes')*60+val('restSeconds'),
      rounds:val('intervalRounds'),
    };
  }
  function preview() {
    const t=readForm();
    const hint=$('#optionSummary');
    const valid=timing.valid(t) && $$('#optionsForm input').every(el=>el.validity.valid);
    hint.classList.toggle('danger',!valid);
    const limits={
      countup:'请输入 0 至 600 的整数，0 表示关闭提醒。',
      countdown:'请设置 1 秒到 10 小时之间的时长，分钟和秒均为 0 至 59。',
      interval:'专注和休息都至少 1 秒，单次休息不超过 60 分钟。设置 2 至 20 轮，累计专注不超过 10 小时。',
    };
    hint.textContent=valid?describe(t)+(S.mode==='countup'?' 设为 0 可关闭提醒。':''):limits[S.mode];
    updatePresets($('#optionPresets'),t,fillForm);
    return valid;
  }
  function fillForm(t) {
    $('#reminder').value=t.reminder;
    $('#downHours').value=Math.floor(t.countdown/3600);
    $('#downMinutes').value=Math.floor(t.countdown/60)%60;
    $('#downSeconds').value=t.countdown%60;
    $('#workMinutes').value=Math.floor(t.work/60);
    $('#workSeconds').value=t.work%60;
    $('#restMinutes').value=Math.floor(t.rest/60);
    $('#restSeconds').value=t.rest%60;
    $('#intervalRounds').value=t.rounds;
    preview();
  }
  function options() {
    $('#optionsTitle').textContent=titles[S.mode];
    $('#timerOptions').setAttribute('aria-label',titles[S.mode]);
    for (const set of $$('[data-options]')) set.hidden=set.disabled=set.dataset.options!==S.mode;
    fillForm(S.timers);
    openModal('timerOptions');
  }

  function render() {
    const extra=timing.standalone(S.mode), up=S.mode==='countup', interval=S.mode==='interval';
    const note=extra?'本轮随手记':'本轮随手记与加时';
    $('#btnNote').setAttribute('aria-label',note);
    $('#btnNote').title=note+' (N)';
    $('#noteShortcut').textContent=extra?'随手记':'随手记与加时';
    $('#lapShortcut').hidden=!up;
    $('#btnLap').hidden=!up || !S.running;
    $('#fsLap').hidden=!up || !S.running || $('#fsLayer').classList.contains('exam-screen');
    const link=$('#lapLink');
    link.hidden=!up || !S.laps.length;
    if (!link.hidden) {
      const last=S.laps.at(-1)-(S.laps.at(-2) || 0);
      link.textContent='第 '+S.laps.length+' 段 · '+splitTime(last);
      link.setAttribute('aria-label','查看分段记录，'+link.textContent);
    }
    $('.clock-info').hidden=link.hidden && $('#timerStatus').hidden;
    const custom=$('#btnCustom');
    custom.title=extra?'设置'+titles[S.mode]:'调整计时时长';
    custom.setAttribute('aria-label',custom.title);
    $('#rhythmTitle').textContent=extra?titles[S.mode]:'计时节奏';
    $('#presets').hidden=extra;
    $('#timerPresets').hidden=!extra;
    $('.cycle').hidden=extra && !interval;
    $('.rhythm [data-action=duration]').disabled=!!S.startedAt;
    if (!extra) return;
    updatePresets($('#timerPresets'),S.timers,apply);
    $('#durationSummary').textContent=describe(S.timers);
  }

  function lap() {
    if (S.mode!=='countup' || !S.running || saving) return;
    if (timerConflict(readLocal(TIMER_KEY,null))) { syncTimerTab(); return; }
    const elapsed=Math.round(actualElapsedSeconds()*1000);
    const previous=S.laps.at(-1) || 0;
    if (elapsed-previous<10) return;
    S.laps.push(elapsed);
    saveTimerState();
    render();
    toast('第 '+S.laps.length+' 段 · '+splitTime(elapsed-previous));
  }
  function lapRows() {
    return S.laps.map((ms,i)=>[i+1,splitTime(ms-(S.laps[i-1] || 0)),splitTime(ms)]);
  }
  function showLaps() {
    const list=$('#lapList');
    list.innerHTML='<div><span>分段</span><span>分段用时</span><span>累计用时</span></div>'+
      lapRows().reverse().map(([n,time,sum])=>'<div><span>'+pad(n)+'</span><b>'+time+'</b><span>'+sum+'</span></div>').join('');
    list.scrollTop=0;
    openModal('lapModal');
  }
  function exportLaps() {
    const csv=['分段,分段用时,累计用时',...lapRows().map(row=>row.join(','))].join('\r\n');
    downloadFile(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}),'分段计时-'+fmtDate(S.startedAt)+'.csv');
  }

  function result() {
    const elapsed=S.acc, ended=S.total>0 && !S.remain;
    const interval=S.mode==='interval'?timing.interval(S.timers,elapsed):null;
    const work=interval?interval.work:elapsed;
    const minutes=Math.round(work/60);
    const title=MODES[S.mode]+(ended?'结束':' · 计时结果');
    $('#resultTitle').textContent=title;
    $('#timerResult').setAttribute('aria-label',title);
    $('#resultTask').textContent=$('#taskInput').value.trim();
    $('#resultTime').textContent=splitTime(Math.round(elapsed*1000));
    $('#resultDetail').textContent=interval?'已完成 '+Math.floor(work/S.timers.work)+' / '+S.timers.rounds+' 轮 · 专注 '+format(Math.floor(work))+' · 休息 '+format(Math.floor(elapsed)-Math.floor(work)):
      S.mode==='countdown'?'已用时间 · 原定 '+format(S.total):'累计用时 · 已扣除暂停';
    $('#resultNote').textContent=S.note.trim();
    $('#resultNote').hidden=!S.note.trim();
    $('#resultLaps').hidden=!S.laps.length;
    $('#resultLaps').textContent='查看 '+S.laps.length+' 个分段并导出';
    const hint=minutes<1?'专注不足 30 秒，本次不计入统计。':
      minutes>600?'本次超过单条专注记录的 10 小时上限，无法作为一条记录保存。':
      '按实际专注时长四舍五入，保存后计 1 次专注，不触发番茄休息。';
    $('#resultHint').textContent=hint+(S.laps.length?'保存或清零前请先导出需要的分段。':'');
    const save=$('#resultSave');
    save.hidden=minutes<1 || minutes>600;
    save.textContent='保存为专注 · '+minutes+' 分钟';
    save.onclick=()=>{ if (!save.hidden) saveRecord('done',minutes,minutes,''); };
    $('#resultContinue').textContent=ended?'再来一次，不保存':'继续计时';
    $('#resultContinue').onclick=()=>{
      closeModal('timerResult');
      if (ended) resetTimer();
      startTimer();
    };
    openModal('timerResult');
  }

  function bind() {
    $('#optionsForm').oninput=preview;
    $('#optionsForm').onsubmit=e=>{
      e.preventDefault();
      if (!preview() || S.startedAt || saving) return;
      apply(readForm());
      closeModal('timerOptions');
    };
    $('#btnLap').onclick=$('#fsLap').onclick=lap;
    $('#lapLink').onclick=$('#resultLaps').onclick=showLaps;
    $('#exportLaps').onclick=exportLaps;
    $('#resultReset').onclick=()=>{
      closeModal('timerResult');
      resetTimer();
    };
  }
  return {bind,render,lap,options,result};
})();
