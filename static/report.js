/* 按所选口径汇总服务端的「任务 × 开始小时」。切换口径不重复下载。 */
function groupFocus(rows, key) {
  const tasks=new Map();
  const hours=Array.from({length:24},(_,hour)=>({hour,minutes:0,count:0}));
  let total=0, count=0;
  for (const r of rows) {
    const task=tasks.get(r.task) || {name:r.task,minutes:0,count:0};
    task.minutes+=r[key];
    task.count+=r.count;
    tasks.set(r.task,task);
    hours[r.hour].minutes+=r[key];
    hours[r.hour].count+=r.count;
    total+=r[key];
    count+=r.count;
  }
  const byValue=(a,b)=>b.minutes-a.minutes || b.count-a.count;
  return {hours,tasks:[...tasks.values()].sort(byValue),total,count,peak:hours.slice().sort(byValue)[0]};
}

const focusReport=(()=>{
  const dial=$('#hourDial');
  const readout=$('#dialReadout');
  let period=7, request=0, data=null, grouped=null, stale=true, cached=false, expanded=false;

  function renderTasks() {
    const rows=grouped.tasks;
    const shown=expanded?rows:rows.slice(0,5);
    const more=$('#rankMore');
    $('#rankRows').innerHTML=shown.map((r,index)=>{
      const name=escapeHtml(r.name || '未命名专注');
      const percent=grouped.total ? 100*r.minutes/grouped.total : 0;
      const share=percent>0 && percent<1?'&lt;1%':Math.round(percent)+'%';
      return '<button class="rank-row" data-rank="'+index+'" title="'+name+' · '+r.count+' 次">'
        +'<span class="rank-text"><span class="truncate">'+name+'</span><b>'+fmtHM(r.minutes)+'</b></span>'
        +'<span class="rank-line"><span class="rank-bar"><i style="width:'+percent+'%"></i></span>'
        +'<span class="rank-share">'+share+'</span></span></button>';
    }).join('');
    more.hidden=rows.length<=5;
    more.textContent=expanded?'收起':'查看全部 '+rows.length+' 项任务';
    more.setAttribute('aria-expanded',String(expanded));
  }

  function highlight(hour) {
    if (!grouped) return;
    const r=grouped.hours[hour];
    const title=pad(hour)+':00–'+pad(hour)+':59';
    readout.innerHTML='<span>'+title+'</span><strong>'+fmtHM(r.minutes)+'</strong>'
      +'<span>'+r.count+' 次'+(hour===grouped.peak.hour && r.minutes?' · 最多':'')+'</span>';
    readout.setAttribute('aria-label','查看 '+title+' 的 '+r.count+' 条记录');
    readout.disabled=!r.count;
    readout.dataset.hour=hour;
    for (const arc of $$('[data-hour]',dial)) arc.classList.toggle('pointed',Number(arc.dataset.hour)===hour);
  }

  function renderDial() {
    const top=Math.max(grouped.peak.minutes,1);
    dial.innerHTML=grouped.hours.map(r=>{
      const {hour,count,minutes}=r;
      const deg=hour*15;
      const h=minutes?Math.max(4,54*minutes/top):0;
      const title=pad(hour)+':00–'+pad(hour)+':59 · '+minutes+' 分钟 · '+count+' 次';
      const attr=count?'role="button" tabindex="0" aria-label="'+title+'"':'aria-hidden="true"';
      // 刻度与点击区域保持固定大小，避免低占比时段很难点中。
      return '<g transform="rotate('+deg+')" '+attr+' data-hour="'+hour+'">'
        +'<path fill="transparent" d="M-10 -76L-17 -138H17L10 -76Z"/>'
        +'<rect class="dial-track" x="-8" y="-133" width="16" height="54" rx="4"/>'
        +'<rect class="dial-fill" x="-8" y="'+(-79-h)+'" width="16" height="'+h+'" rx="'+Math.min(4,h/2)+'"/>'
        +(count && !minutes?'<circle class="dial-fill" cy="-82" r="3"/>':'')
        +(hour%3===0?'<text text-anchor="middle" dominant-baseline="central" transform="translate(0 -148) rotate('+(-deg)+')">'+pad(hour)+'</text>':'')+'</g>';
    }).join('');
    highlight(grouped.peak.hour);
  }

  function render() {
    const active=!!data?.rows?.length;
    $('#reportGrid').hidden=$('#reportAll').hidden=$('#reportHelp').hidden=!active;
    const summary=$('#reportCompare');
    if (!data) {
      summary.textContent='暂无这个周期的缓存，联网后重试。';
      return;
    }
    const until=new Date(data.until+'T12:00:00');
    until.setDate(until.getDate()-1);
    const end=fmtDate(until);
    const caption=(cached?'本机缓存 · ':'')+data.since.slice(5).replace('-','/')+' – '+end.slice(5).replace('-','/');
    if (!active) {
      summary.textContent=caption+' · 这段时间还没有专注记录。';
      return;
    }
    const key=metric==='actual'?'actual_minutes':'minutes';
    grouped=groupFocus(data.rows,key);
    const daily=STATS?.daily || [];
    const previous=daily.slice(-period*2,-period);
    let delta='';
    if (!cached && daily.at(-1)?.date===end && previous.length===period) {
      const diff=grouped.total-previous.reduce((sum,row)=>sum+dayMinutes(row),0);
      delta=diff===0?'与前 '+period+' 天持平':'比前 '+period+' 天'+(diff>0?'多 ':'少 ')+fmtHM(Math.abs(diff));
    }
    summary.innerHTML=escapeHtml(caption)+' · '+(metric==='actual'?'实际投入':'计划入账')+' <strong>'+fmtHM(grouped.total)+'</strong>'+(delta?'，'+delta:'');
    renderTasks();
    renderDial();
  }

  function drill(extra={}) {
    if (!data) return;
    const last=new Date(data.until+'T12:00:00');
    last.setDate(last.getDate()-1);
    showRecords({date:data.since,to:fmtDate(last),...extra});
  }
  $('#reportAll').onclick=()=>drill();
  $('#rankRows').onclick=e=>{
    const row=e.target.closest('button');
    if (row) drill({task:grouped.tasks[Number(row.dataset.rank)].name});
  };
  $('#rankMore').onclick=()=>{
    expanded=!expanded;
    renderTasks();
    if (!expanded) $('#reportTitle').scrollIntoView({block:'start'});
  };
  function arcAt(event) { return event.target.closest('[data-hour][role=button]'); }
  function inspect(event) {
    const arc=arcAt(event);
    if (arc) highlight(Number(arc.dataset.hour));
  }
  dial.onpointerover=inspect;
  dial.onfocusin=inspect;
  dial.onpointerleave=()=>{ if (grouped && !dial.contains(document.activeElement)) highlight(grouped.peak.hour); };
  dial.onclick=e=>{
    const arc=arcAt(e);
    if (arc) drill({hour:Number(arc.dataset.hour)});
  };
  dial.onkeydown=e=>{
    if (e.key==='Enter' || e.code==='Space') {
      e.preventDefault();
      e.stopPropagation();
      dial.onclick(e);
    }
  };
  readout.onclick=()=>drill({hour:Number(readout.dataset.hour)});

  async function show() {
    if (!stale) return;
    stale=false;
    const seq=++request;
    const offset=-new Date().getTimezoneOffset();
    const key='dlpromo_focus_'+period;
    const result=await api('/api/focus_summary?days='+period+'&tz_offset='+offset);
    if (request!==seq) return;
    cached=!result.ok;
    data=result.ok ? result.data : readLocal(key,null);
    if (result.ok) cacheLocal(key,data);
    render();
  }
  function refresh() {
    stale=true;
    if (document.body.dataset.view==='stats' && !$('#analysisFocus').hidden) show();
  }
  for (const b of $$('#reportPeriod button')) b.onclick=()=>{
    if (Number(b.dataset.period)===period && !cached) return;
    period=Number(b.dataset.period);
    for (const opt of $$('#reportPeriod button')) {
      opt.classList.toggle('active',b===opt);
      opt.setAttribute('aria-pressed',String(b===opt));
    }
    data=grouped=null;
    $('#reportGrid').hidden=$('#reportAll').hidden=$('#reportHelp').hidden=true;
    $('#reportCompare').textContent='正在读取任务与时段…';
    expanded=false;
    refresh();
  };
  return {show,refresh,render};
})();
