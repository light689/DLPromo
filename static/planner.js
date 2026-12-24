// The plan is a local ordered list of quotas. Never copy timers or records into it.
window.planner = (() => {
  const key = 'dlpromo_plan_v1';
  const date = () => fmtDate(new Date());
  function stored() {
    const saved = readLocal(key, {});
    const items = Array.isArray(saved.items) ? saved.items.filter(t =>
      t && typeof t.name==='string' && t.name.trim() && t.name.length<=200 &&
      Number.isInteger(t.target) && t.target>0 && t.target<=99) : [];
    return { date:saved.date, items };
  }
  function items() {
    const data = stored();
    return data.date===date() ? data.items : [];
  }
  function counts() {
    const today = date();
    const totals = new Map(tasksDate===today ? TASKS.map(t=>[t.name,t.today_pomos||0]) : []);
    // A response may have been lost even though an upload succeeded.
    const seen = new Set(readLocal('pomo_recs',[]).map(r=>r.session_id).filter(Boolean));
    for (const r of readLocal(PENDING_KEY,[])) {
      if (r.kind!=='abandon' && r.end_at?.startsWith(today) && !seen.has(r.session_id)) {
        totals.set(r.task,(totals.get(r.task)||0)+1);
      }
    }
    return totals;
  }
  function today() {
    const done = counts();
    return items().map(({name,target})=>({name,target_pomos:target,completed_pomos:done.get(name)||0}));
  }
  function estimate(left) {
    const {focus,short,long}=S.durations;
    const every=S.opts.longEvery;
    const rests=Math.max(0,left-1);
    const longs=Math.floor((S.round+rests)/every)-Math.floor(S.round/every);
    return { work:left*focus, rest:short*(rests-longs)+long*longs };
  }
  function changed() {
    updateTaskList();
    document.dispatchEvent(new Event('deskupdate'));
  }
  function save(rows) {
    try { localStorage.setItem(key,JSON.stringify({date:date(),items:rows})); }
    catch { toast('今日计划未保存，请检查浏览器存储空间','err');return false; }
    changed();
    return true;
  }
  function render() {
    if (document.body.dataset.view!=='plan') return;
    const plan=today();
    const target=plan.reduce((n,t)=>n+t.target_pomos,0);
    const done=plan.reduce((n,t)=>n+Math.min(t.completed_pomos,t.target_pomos),0);
    const {work,rest}=estimate(target-done);
    $('#planHeading').textContent = plan.length ? '今天的顺序' : '安排今天';
    $('#planEstimate').hidden = !plan.length;
    $('#planTotal').textContent = '已完成 '+done+' / '+target+' 个番茄';
    $('#planTime').textContent = work ? '预计还需专注 '+fmtHM(work)+(rest?'，轮间休息 '+fmtHM(rest):'') : '今天的安排已完成';
    $('#planStrip').innerHTML = plan.map(t=>'<span style="flex:'+t.target_pomos+'"><i style="width:'+Math.min(100,100*t.completed_pomos/t.target_pomos)+'%"></i></span>').join('');
    $('#planRows').innerHTML = plan.map((t,i)=>{
      const complete=t.completed_pomos>=t.target_pomos;
      const name=escapeHtml(t.name);
      const control=(action,svg,label,disabled=false)=>'<button class="icon-btn" data-plan="'+action+'" title="'+label+'" aria-label="'+label+' · '+name+'"'+(disabled?' disabled':'')+'>'+icon(svg)+'</button>';
      return '<div data-index="'+i+'" class="plan-row'+(complete?' complete':'')+'">'
        +'<b>'+(complete?icon('done'):pad(i+1))+'</b>'
        +'<div class="plan-name"><button data-plan="select">'+name+'</button><small>'+t.completed_pomos+' / '+t.target_pomos+' 个番茄</small></div>'
        +'<div class="plan-buttons">'+control('up','up','上移',!i)+control('down','up','下移',i===plan.length-1)
        +control('edit','pencil','调整数量')+control('remove','close','移出计划')+'</div>'
        +'<button data-plan="start" class="btn btn-sm '+(complete?'':'primary')+'">'+icon('play')+(complete?'再专注':'开始')+'</button></div>';
    }).join('') || '<div class="empty"><img src="/static/still-life.svg" alt="" width="146" height="82"><p>选一件今天想做的事，给它留几个番茄。</p></div>';
    const last=stored();
    $('#copyPlan').hidden=!(last.date && last.date<date() && last.items.length);
    $('#copyPlan').textContent='沿用 '+(last.date||'')+' 的安排';
    const planned=new Set(plan.map(t=>t.name));
    const suggested=taskView().filter(t=>!planned.has(t.name) && taskState(t)==='active').slice(0,8);
    $('#planSuggestions').innerHTML = suggested.length
      ? '<h3>从进行中的任务添加</h3>'+suggested.map(t=>'<button class="btn btn-sm" data-suggest="'+escapeHtml(t.name)+'">'+icon('add')+'<span class="truncate">'+escapeHtml(t.name)+'</span></button>').join('') : '';
  }
  const name=$('#planName'), target=$('#planTarget');
  function explain() {
    const done=counts().get(name.value.trim())||0;
    const left=Math.max(0,Number(target.value)-done);
    $('#planNote').textContent=target.checkValidity() ? '今天同名任务已入账 '+done+' 个。'+(left?'还需专注 '+fmtHM(left*S.durations.focus)+'。':'已达到计划数量。')+'不会改动长期目标。' : '每天每项可安排 1 至 99 个番茄。';
  }
  function suggestCount() {
    const task=name.value.trim();
    const existing=items().find(t=>t.name===task);
    target.value=existing?.target || Math.min(99,(counts().get(task)||0)+1);
    explain();
  }
  function open(task='') {
    const exists=items().some(t=>t.name===task);
    const title=exists?'调整今日计划':'加入今日计划';
    $('#planTitle').textContent=title;
    $('#planModal').setAttribute('aria-label',title);
    name.value=task;
    name.readOnly=exists;
    suggestCount();
    openModal('planModal');
  }
  name.oninput=suggestCount;
  target.oninput=explain;
  $('#planForm').onsubmit=e=>{
    e.preventDefault();
    const task=name.value.trim();
    if(!task) { name.focus();toast('请填写任务名称','warn');return; }
    const list=items(), row=list.find(t=>t.name===task);
    if(row) row.target=Number(target.value);
    else list.push({name:task,target:Number(target.value)});
    if(save(list)){
      closeModal('planModal');
      toast('已安排 · '+task+' × '+target.value);
    }
  };
  $('#copyPlan').onclick=()=>{
    const last=stored();
    if(last.date<date() && last.items.length) save(last.items);
  };
  $('#planRows').onclick=e=>{
    const button=e.target.closest('[data-plan]');
    if(!button) return;
    const list=items();
    const i=Number(button.closest('[data-index]').dataset.index), item=list[i];
    if(!item) { render();return; }
    const action=button.dataset.plan;
    if(action==='start' || action==='select') {
      if(S.startedAt || saving) { toast('请先结束本轮计时','warn');return; }
      navigate('focus');
      chooseTask(item.name,action==='start');
    } else if(action==='edit') open(item.name);
    else if(action==='remove') {
      list.splice(i,1);
      if(save(list)) toast('已移出今日计划');
    } else {
      const next=i+(action==='up'?-1:1);
      if(!list[next])return;
      [list[i],list[next]]=[list[next],list[i]];
      if(save(list)) {
        const row=$('#planRows [data-index="'+next+'"]');
        const focus=$('[data-plan="'+action+'"]',row);
        (focus.disabled ? $('[data-plan="select"]',row) : focus).focus();
      }
    }
  };
  $('#planSuggestions').onclick=e=>{
    const b=e.target.closest('[data-suggest]');
    if(b) open(b.dataset.suggest);
  };
  document.addEventListener('deskupdate',render);
  window.addEventListener('storage',e=>{ if (e.key===key) changed(); });
  return { open, today, render };
})();
