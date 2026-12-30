/* 记录、日历和导出使用同一组筛选条件。只把未筛选的最近一页作为离线样本。 */
const REC_LIMIT = 100;
const emptyFilters = {kind:'all',date:'',to:'',q:'',task:null,hour:null};
let filters = {...emptyFilters};
let records = [], recordTotal = 0, recordSummary = null, localRecords = false;
let recordsRequest = 0, recentRequest = 0, searchDelay;

function recordParams(f) {
  const p = new URLSearchParams();
  if (f.kind !== 'all') p.set('kind',f.kind);
  if (f.date) p.set('from',f.date);
  if (f.date || f.to) p.set('to',f.to || f.date);
  if (f.q) p.set('q',f.q);
  if (f.task != null) p.set('task',f.task);
  if (f.hour != null) p.set('hour',f.hour);
  return p;
}

// SQLite 的 lower() 只折叠 ASCII 大小写，本机缓存保持相同口径。
function matchesRecord(r, f=filters) {
  const day = r.end_at.slice(0,10);
  const fold = s => s.replace(/[A-Z]/g,c=>c.toLowerCase());
  return (f.kind==='all' || r.kind===f.kind) && (!f.date || day>=f.date)
    && (!(f.to || f.date) || day<=(f.to || f.date))
    && (f.task==null || r.task===f.task)
    && (f.hour==null || +r.start_at.slice(11,13)===f.hour)
    && (!f.q || [r.task,r.reason].some(value=>fold(value||'').includes(fold(f.q))));
}

function recordTotals(rows) {
  return rows.reduce((a,r)=>{
    if (r.kind!=='abandon') a.minutes+=r.planned_minutes;
    a.actual_minutes+=r.actual_minutes;
    return a;
  },{minutes:0,actual_minutes:0});
}

function saveRecent(page, id) {
  if (id!==recentRequest || !page.ok) return;
  cacheLocal('pomo_recs',page.data.slice(0,REC_LIMIT));
  document.dispatchEvent(new Event('deskupdate'));
}

async function loadRecords(append=false, refreshRecent=false) {
  const request=++recordsRequest;
  const params=recordParams(filters);
  const filtered=!!params.toString();
  const recentId=!append && (refreshRecent || !filtered) ? ++recentRequest : 0;
  const more=$('#btnLoadMore');
  more.disabled=true;
  params.set('limit',REC_LIMIT);
  params.set('offset',append ? records.length : 0);
  const pending=[api('/api/records?'+params)];
  if (filtered && recentId) pending.push(api('/api/records?limit='+REC_LIMIT));
  const [j, latest]=await Promise.all(pending);
  if (recentId) saveRecent(latest || j,recentId);
  if (request!==recordsRequest) return;
  more.disabled=false;
  if (!j.ok && append) {
    toast(globalThis.dlAndroid?.local?'暂时无法读取更多本机记录':'暂时无法读取更多记录，请联网后重试','warn');
    return;
  }
  localRecords=!j.ok;
  if (j.ok) {
    recordTotal=j.total;
    records=append ? records.concat(j.data) : j.data;
    recordSummary=j.summary;
  } else {
    records=readLocal('pomo_recs',[]).filter(r=>matchesRecord(r));
    recordTotal=records.length;
    recordSummary=recordTotals(records);
  }
  more.hidden=records.length>=recordTotal;
  more.textContent='加载更多（'+records.length+' / '+recordTotal+'）';
  renderRecords();
}

function unsyncedRecords(rows) {
  const seen=new Set(rows.map(r=>r.session_id).filter(Boolean));
  return readLocal(PENDING_KEY,[]).filter(r=>!seen.has(r.session_id));
}

function renderRecords() {
  const queued=unsyncedRecords(records).filter(r=>matchesRecord(r));
  const onDevice=globalThis.dlAndroid?.local;
  const waiting=onDevice?'待写入':'待同步';
  const empty=$('#recEmpty');
  const filtered=!!recordParams(filters).toString();
  empty.hidden=!!(records.length || queued.length);
  empty.textContent=filtered?'没有符合筛选条件的记录':'完成一次专注或补记后，记录会出现在这里';
  const summary=recordSummary || recordTotals(records);
  $('#recCount').textContent=(localRecords?'近 '+REC_LIMIT+' 条缓存中匹配 ':'共 ')+recordTotal+' 条'
    +' · 入账 '+fmtHM(summary.minutes)+' · 实际 '+fmtHM(summary.actual_minutes)
    +(queued.length?' · 另有 '+queued.length+' 条'+waiting:'');
  $('#exportHint').textContent=filtered?'导出筛选结果':'全部导出';
  $('#exportHint').title=onDevice?'导出所有匹配的本机记录，不受分页影响':'导出所有匹配的已同步记录，不受分页影响';
  for (const b of $$('#archiveExport .btn')) {
    b.disabled=localRecords || !recordTotal;
    b.title=localRecords?(onDevice?'请先刷新本机记录':'联网后可导出完整记录'):$('#exportHint').title;
  }
  function row(r,local) {
    const date = r.end_at.slice(0,10);
    const crossesDay = !r.start_at.startsWith(date);
    const time = (crossesDay?r.start_at.slice(5,10)+' ':'')+r.start_at.slice(11,16)+'–'+r.end_at.slice(11,16);
    const reason = r.reason ? '<span class="rec-reason">'+escapeHtml(r.reason)+'</span>' : '';
    return '<tr data-id="'+(local ? '' : r.id)+'">'
      +'<td class="c-date">'+escapeHtml(date)+'<span class="c-time">'+escapeHtml(time)+'</span></td>'
      +'<td><span class="bd bd-'+escapeHtml(r.kind)+'">'+KIND_CN[r.kind]+'</span></td>'
      +'<td class="c-task"><button data-act="task" data-task="'+escapeHtml(r.task||'')+'" title="只看此任务">'+escapeHtml(r.task||'未命名专注')+'</button></td>'
      +'<td class="c-min">计划 '+r.planned_minutes+' / 实际 '+r.actual_minutes+' 分</td>'
      +'<td class="c-reason">'+reason+'</td>'
      +'<td class="c-act">'+(local?'<span class="muted">'+waiting+'</span>':'<button class="btn btn-sm" data-act="edit">编辑</button> <button class="btn btn-sm danger" data-act="del">删除</button>')+'</td></tr>';
  }
  $('#recBody').innerHTML=queued.map(r=>row(r,true)).join('')+records.map(r=>row(r,false)).join('');
}

function applyRecordFilters(update={}) {
  clearTimeout(searchDelay);
  filters={...filters,...update};
  const f=filters;
  const start=$('#recordDate'), end=$('#recordTo');
  start.value=f.date;
  end.value=f.to;
  for (const input of [start,end]) input.classList.toggle('blank',!input.value);
  end.min=f.date || '0001-01-01';
  if ($('#recordSearch').value.trim()!==f.q) $('#recordSearch').value=f.q;
  $('#clearDate').hidden=!(f.date || f.to);
  const selectedScope=[];
  if (f.task!=null) selectedScope.push(['task',f.task || '未命名专注']);
  if (f.hour!=null) selectedScope.push(['hour',pad(f.hour)+':00–'+pad(f.hour)+':59 开始']);
  const scope=$('#recordScope');
  scope.hidden=!recordParams(f).toString();
  scope.innerHTML=selectedScope.map(([key,label])=>'<button class="btn btn-sm" data-remove="'+key+'" aria-label="移除筛选 · '+escapeHtml(label)+'"><span class="truncate">'+escapeHtml(label)+'</span>'+icon('close')+'</button>').join('')
    +'<button class="more" data-remove="all">重置筛选</button>';
  for (const b of $$('#filters button')) {
    const selected=b.dataset.kind===f.kind;
    b.classList.toggle('active',selected);
    b.setAttribute('aria-pressed',String(selected));
  }
  records=[]; recordTotal=0; recordSummary=null;
  $('#recBody').replaceChildren();
  $('#recEmpty').hidden=false;
  $('#recEmpty').textContent='正在读取…';
  $('#recCount').textContent='';
  $('#btnLoadMore').hidden=true;
  for (const b of $$('#archiveExport .btn')) b.disabled=true;
  loadRecords();
}

function showRecords(options={}) {
  navigate('records');
  window.scrollTo(0,0);
  if (options.date) $('#archiveToggle').setAttribute('aria-expanded','true');
  applyRecordFilters({...emptyFilters,...options});
}
$('#archiveToggle').onclick=e=>{
  const button=e.currentTarget;
  button.setAttribute('aria-expanded',String(button.getAttribute('aria-expanded')!=='true'));
};
for (const input of $$('.archive-dates input')) input.classList.toggle('blank',!input.value);
$('#recordScope').onclick=e=>{
  const remove=e.target.closest('button')?.dataset.remove;
  if (remove) applyRecordFilters(remove==='all'?emptyFilters:{[remove]:null});
};
$$('#filters button').forEach(b=>b.onclick=()=>applyRecordFilters({kind:b.dataset.kind}));
$('#recordSearch').oninput=e=>{
  clearTimeout(searchDelay);
  if (e.isComposing) return;
  filters.q=e.target.value.trim();
  searchDelay=setTimeout(()=>applyRecordFilters(),220);
};
$('#recordSearch').onkeydown=e=>{
  if (e.key==='Enter' && !e.isComposing) {
    e.preventDefault();
    applyRecordFilters({q:e.target.value.trim()});
  }
};
$('#recordDate').onchange=e=>{
  const date=e.target.value;
  applyRecordFilters({date,to:date && filters.to>=date?filters.to:''});
};
$('#recordTo').onchange=e=>{
  const to=e.target.value;
  if (to && filters.date>to) {
    e.target.value=filters.to;
    toast('结束日期不能早于开始日期','warn');
  } else applyRecordFilters({date:filters.date || to,to});
};
$$('[data-recent-days]').forEach(b=>b.onclick=()=>{
  const from=new Date(), to=fmtDate(from);
  from.setDate(from.getDate()+1-Number(b.dataset.recentDays));
  applyRecordFilters({date:fmtDate(from),to});
});
$('#clearDate').onclick=()=>applyRecordFilters({date:'',to:''});
$('#btnLoadMore').onclick=()=>loadRecords(true);

// 补记通过同一个持久化队列提交，独立于正在计时的番茄。
let editingId=null;
function openEdit(record=null) {
  editingId=record?.id ?? null;
  const today=fmtDate(new Date());
  const date=filters.to || filters.date || today;
  const end=new Date((date>today?today:date)+'T'+fmtDT(new Date()).slice(11));
  const planned=S.durations.focus;
  const r=record || {kind:'done',task:filters.task ?? $('#taskInput').value,reason:'',
    planned_minutes:planned,actual_minutes:planned,
    start_at:fmtDT(new Date(end.getTime()-planned*60000)),end_at:fmtDT(end)};
  $('#editTitle').textContent=record?'编辑记录':'补记专注';
  $('#editModal').setAttribute('aria-label',$('#editTitle').textContent);
  $('#eKind').value=r.kind;
  $('#ePlanned').value=r.planned_minutes;
  $('#eActual').value=r.actual_minutes;
  $('#eTask').value=r.task;
  $('#eReason').value=r.reason;
  $('#eStart').value=fmtDTLocal(r.start_at);
  $('#eEnd').value=fmtDTLocal(r.end_at);
  $('#eDelete').hidden=!record;
  $('#manualHint').hidden=!!record;
  setRecordKind();
  openModal('editModal');
}

function setRecordKind() {
  const required=$('#eKind').value==='abandon';
  $('#eReason').required=required;
  $('#reasonLabel').textContent=required?'放弃原因（必填）':'备注';
}
$('#eKind').onchange=setRecordKind;
$('#addRecord').onclick=()=>openEdit();
$('#fitTimes').onclick=()=>{
  if (!$('#eEnd').reportValidity() || !$('#eActual').reportValidity()) return;
  const end=new Date($('#eEnd').value);
  $('#eStart').value=fmtDTLocal(fmtDT(new Date(end.getTime()-Number($('#eActual').value)*60000)));
};

function lockRecordForm(locked) {
  $('#eSave').disabled=$('#eCancel').disabled=$('#eDelete').disabled=locked;
  const modal=$('#editModal');
  if (locked) modal.dataset.locked='true';
  else delete modal.dataset.locked;
  $('.x',modal).disabled=locked;
}
$('#recordForm').onsubmit=async e=>{
  e.preventDefault();
  if ($('#eSave').disabled) return;
  const payload={kind:$('#eKind').value,task:$('#eTask').value.trim(),reason:$('#eReason').value.trim(),
    planned_minutes:Number($('#ePlanned').value), actual_minutes:Number($('#eActual').value),
    start_at:dtFromLocal($('#eStart').value),end_at:dtFromLocal($('#eEnd').value)};
  if (payload.kind==='abandon' && !payload.reason) {
    toast('请填写放弃原因','warn'); $('#eReason').focus(); return;
  }
  if (payload.start_at>payload.end_at) {
    toast('结束时间不能早于开始时间','warn'); $('#eEnd').focus(); return;
  }
  if (payload.end_at>fmtDT(new Date())) {
    toast('结束时间不能晚于现在','warn'); $('#eEnd').focus(); return;
  }
  lockRecordForm(true);
  try {
    if (editingId==null) {
      payload.session_id=newSessionId();
      queueRecord(payload);
      closeModal('editModal');
      const notice=globalThis.dlAndroid?.local?'已补记':'已补记，等待同步';
      toast(matchesRecord(payload)?notice:'已补记，当前筛选条件下不可见');
      // 若正有一批记录在上传，新提交的补记仍需单独同步。
      flushQueue(true);
    } else {
      const res=await api('/api/records/'+editingId,{method:'PATCH',body:payload});
      if (!res.ok) { toast(res.error||'更新失败','err'); return; }
      closeModal('editModal');
      toast('已更新记录');
      refreshAll();
    }
  } catch (_) {
    toast('本机存储不可用，请检查剩余空间','err');
  } finally { lockRecordForm(false); }
};

async function removeRecord(id,btn) {
  if (btn.disabled) return;
  if (btn.id==='eDelete') lockRecordForm(true);
  else btn.disabled=true;
  const res=await api('/api/records/'+id,{method:'DELETE'});
  if (btn.id==='eDelete') lockRecordForm(false);
  else btn.disabled=false;
  if (res.ok) {
    toast('已删除记录');
    if (btn.id==='eDelete') closeModal('editModal');
    refreshAll();
  } else toast(res.error || '删除失败','err');
}
$('#eDelete').onclick=async e=>{
  if (!editingId || !confirm('确定删除这条专注记录？')) return;
  await removeRecord(editingId,e.currentTarget);
};

$('#recBody').onclick=e=>{
  const btn=e.target.closest('button[data-act]');
  if (!btn) return;
  const id=Number(btn.closest('tr').dataset.id);
  const rec=records.find(r=>r.id===id);
  if (btn.dataset.act==='task') {
    applyRecordFilters({task:rec?.task ?? btn.dataset.task});
    $('#recordSearch').scrollIntoView({block:'center'});
  } else if (rec && btn.dataset.act==='edit') openEdit(rec);
  else if (rec && btn.dataset.act==='del') {
    if (btn.dataset.confirm) { removeRecord(id,btn); return; }
    btn.dataset.confirm='1';
    btn.textContent='确认？';
    setTimeout(()=>{ delete btn.dataset.confirm; btn.textContent='删除'; },3000);
  }
};

function downloadFile(blob,filename) {
  if (globalThis.dlAndroid) return dlAndroid.save(filename,blob);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=filename;
  document.body.appendChild(a);
  a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
async function exportRecords(format,btn) {
  const params=recordParams(filters);
  params.set('format',format);
  btn.disabled=true;
  try {
    const name='DLPromo-'+fmtDate(new Date())+'.'+format;
    if (globalThis.dlAndroid?.local) {
      await dlAndroid.save(name,null,'/api/export?'+params);
      return;
    }
    const response=await fetch('/api/export?'+params,{mode:'same-origin',signal:AbortSignal.timeout(30000)});
    if (response.status===401) { authExpired=true; updateSyncStatus(); }
    if (!response.ok || !response.headers.get('content-disposition')?.startsWith('attachment')) {
      throw new Error('Export unavailable');
    }
    if (await downloadFile(await response.blob(),name)===false) return;
    if (readLocal(PENDING_KEY,[]).length) toast('已导出匹配的已同步记录，待同步内容未包含在内','warn');
  } catch (_) {
    toast(authExpired?'请重新登录后导出':'导出失败，请检查连接后重试','err');
  } finally { btn.disabled=localRecords || !recordTotal; }
}
$('#btnExportJson').onclick=e=>exportRecords('json',e.currentTarget);
$('#btnExportCsv').onclick=e=>exportRecords('csv',e.currentTarget);
