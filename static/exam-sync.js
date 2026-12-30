// The local row and its pending change live in ONE storage write. No running
// state or device time crosses the network. A reset creates a new generation.
function examValues({name,duration,used,alerts,generation}) {
  return {name,duration,used:Math.round(used),alerts:[...alerts],generation};
}

function sameExam(a,b) {
  return a && b && a.name===b.name && a.duration===b.duration && a.generation===b.generation &&
    a.used===b.used && String(a.alerts)===String(b.alerts);
}

function pendingExam(exam,before=null) {
  const data=exam.deleted ? {deleted:true} : examValues(exam);
  return {id:exam.id,...data,revision:before?.revision || 0,operation:newSessionId(),
    base:before?.operation ? before.base : before ? examValues(before) : null};
}

function newExam(data) {
  return {...data,id:newSessionId(),generation:newSessionId()};
}

function mergeExam(local,remote,sent) {
  if (local && remote.revision<local.revision) return {row:local};
  if (remote.deleted) return {row:null,notice:local?.operation && !local.deleted ? '其他设备已删除这场考试' : ''};
  const saved={id:remote.id,revision:remote.revision,...examValues(remote)};
  if (!local) return {row:saved};
  if (remote.revision===local.revision && !sent) return {row:local};
  if (!local.operation || remote.operation===local.operation || sameExam(local,saved)) return {row:saved};

  // A checkpoint, edit or delete was made while the previous request was
  // in flight. Acknowledge its version without discarding the newer change.
  if (sent?.operation===remote.operation) return {row:pendingExam(local,saved)};
  if (local.deleted) {
    if (sameExam(local.base,saved)) return {row:pendingExam(local,saved)};
    return {row:saved,notice:'另一台设备更新了这场考试，本次删除已取消'};
  }

  const base=local.base;
  const merged={...saved};
  let conflict=false;
  for (const key of ['name','duration','alerts']) {
    if (String(local[key])===String(saved[key]) || String(local[key])===String(base?.[key])) continue;
    if (!base || String(saved[key])===String(base[key])) merged[key]=local[key];
    else conflict=true;
  }

  if (local.generation===saved.generation) {
    merged.used=Math.max(local.used,saved.used);
  } else if (saved.generation===base?.generation) {
    merged.generation=local.generation;
    merged.used=local.used;
  }
  if (conflict || merged.used>merged.duration || merged.alerts.some(n=>n*60000>=merged.duration)) {
    // Both devices changed the same field. Preserve both versions for review.
    const name=local.name.slice(0,92).replace(/[\ud800-\udbff]$/,'')+' · 本机副本';
    return {row:saved,copy:pendingExam(newExam({...examValues(local),name})),
      notice:'两台设备分别修改了考试，已保留本机副本'};
  }
  return {row:sameExam(merged,saved) ? saved : pendingExam(merged,saved)};
}

function createExamStore(onChange) {
  const key='dlpromo_exams_v1';
  const interval=15000;
  let rows=[], busy=null, pull=false, again=false, error='', lastSync=0, lastSend=0;
  const visible=()=>rows.filter(r=>!r.deleted).map(r=>({id:r.id,...examValues(r)}));
  const pending=()=>rows.filter(e=>e.operation);
  const lookup=id=>rows.find(e=>e.id===id);
  let raw=null;

  function persist(next) {
    storeImportant(key,next);
    raw=JSON.stringify(next);
    rows=next;
  }

  // Old local-only exams had neither ids nor reminders. Persist their ids
  // before the first upload so a reload or an offline restart keeps them.
  function reload(notify=true) {
    const value=localStorage.getItem(key);
    if (raw===value) return;
    const records=readLocal(key,[]);
    const migrated=records.map(r=>{
      if (r?.id && Number.isInteger(r.revision) && (r.deleted || (r.generation && Array.isArray(r.alerts)))) return r;
      if (typeof r?.name!=='string' || !r.name.trim() || !Number.isInteger(r.duration) ||
        r.duration<60000 || r.duration>86400000 || r.duration%60000 || !Number.isFinite(r.used)) return null;
      const alerts=Array.isArray(r.alerts) ? examMilestones(r.alerts.join(','),r.duration) || [] : [];
      return pendingExam(newExam({name:r.name.trim(),duration:r.duration,
        used:Math.min(r.duration,Math.max(0,r.used)),alerts}));
    }).filter(Boolean);
    if (migrated.some((r,i)=>r!==records[i]) || migrated.length!==records.length) persist(migrated);
    else { raw=value; rows=migrated; }
    if (notify) onChange(visible());
  }

  function save(exam,{remove=false,checkpoint=false}={}) {
    const old=lookup(exam.id);
    reload();
    const current=lookup(exam.id);
    if (old!==current && !sameExam(old,current)) {
      toast('这场考试在其他标签页有更新，请检查进度','warn');
      return false;
    }
    if (remove || !sameExam(exam,current)) {
      const change=pendingExam(remove?{id:exam.id,deleted:true}:exam,current);
      persist(current?rows.map(r=>r===current?change:r):[...rows,change]);
    }
    if (!checkpoint || Date.now()-lastSend>=interval) {
      if (document.hidden) sendOnHide(lookup(exam.id));
      else sync(false);
    }
    updateSyncStatus();
    return true;
  }

  function receive(data,sent) {
    // A logout in another tab can clear the site while a request is in flight.
    if (raw!==null && localStorage.getItem(key)===null) return;
    reload();
    const next=new Map(rows.map(r=>[r.id,r]));
    const notices=new Set();
    let changed=false;
    for (const remote of data) {
      const local=next.get(remote.id);
      const {row,copy,notice}=mergeExam(local,remote,sent);
      if (row===local || (!local && !row)) continue;
      if (notice) notices.add(notice);
      if (row) next.set(remote.id,row);
      else next.delete(remote.id);
      if (copy) next.set(copy.id,copy);
      if (copy || row?.operation) again=true;
      changed=true;
    }
    if (!changed) return;
    persist(Array.from(next.values()));
    onChange(visible());
    for (const message of notices) toast(message,'warn');
  }

  function upload(row,keepalive=false) {
    const {id,revision,operation}=row;
    const body={revision,operation};
    if (!row.deleted) Object.assign(body,examValues(row));
    return api('/api/exams/'+encodeURIComponent(id),{method:row.deleted?'DELETE':'PUT',body,keepalive});
  }

  // The browser may freeze the page before a queued Web Lock can run. Send
  // the final paused checkpoint immediately. The next load also retries it.
  function sendOnHide(row) {
    if (!row?.operation || (!navigator.onLine && !globalThis.dlAndroid?.local) || authExpired) return;
    upload(row,true).then(result=>{
      if (result.ok && localStorage.getItem(key)) receive([result.data],row);
    }).catch(()=>{}).finally(updateSyncStatus);
  }

  async function transfer() {
    // Limit retries under a continuous stream of writes from another device.
    for(let attempt=0;attempt<4;attempt++) {
      reload();
      again=false;
      const refresh=pull;
      pull=false;
      for (const item of pending()) {
        const row=lookup(item.id);
        if (!row?.operation) continue;
        lastSend=Date.now();
        const result=await upload(row);
        if (result.ok || (result.conflict && result.data)) {
          receive([result.data],row);
          lastSync=Date.now();
        } else {
          error=result.error || '考试同步暂未完成';
          if (result.retryable) return;
        }
      }
      if (refresh) {
        const result=await api('/api/exams');
        if (!result.ok || !Array.isArray(result.data)) {
          error=result.error || '无法获取考试';
          return;
        }
        receive(result.data);
        lastSync=Date.now();
      }
      if (!again && !pull) return;
    }
  }

  function sync(refresh=true) {
    if (!navigator.onLine && !globalThis.dlAndroid?.local) {updateSyncStatus();return Promise.resolve();}
    pull ||= refresh;
    if (busy) {again=true;return busy;}
    error='';
    busy=syncExclusive(key,transfer)
      .catch(()=>{error='考试同步中断，请检查存储空间或重试';})
      .finally(()=>{busy=null;updateSyncStatus();});
    updateSyncStatus();
    return busy;
  }

  function backup() {
    return visible().map(({name,duration,used,alerts})=>({name,duration,used,alerts}));
  }
  function withImported(items) {
    reload();
    const next=[...rows];
    const copies=backup();
    for(const item of items) {
      const match=copies.findIndex(r=>sameExam(item,r));
      if (match!==-1) copies.splice(match,1);
      else next.push(pendingExam(newExam(item)));
    }
    return JSON.stringify(next);
  }
  try { reload(false); } catch { error='本机存储不可用'; }
  window.addEventListener('storage',event=>{
    if (event.key!==key) return;
    reload();
    updateSyncStatus();
  });
  return {
    visible,save,sync,backup,withImported,
    get pending(){return pending().length;},
    get syncing(){return !!busy;},
    get lastSync(){return lastSync;},
    get error(){return error;}
  };
}
