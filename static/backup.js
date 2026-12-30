/* 设备间可携带的内容是明确列出的偏好、计划和考试。文件键名绝不作为存储键使用。 */
function deviceSnapshot() {
  const saved=key=>localStorage.getItem('dlpromo_'+key);
  return {
    kind:'DLPromo.device', version:1, created:new Date().toISOString(),
    timer:{durations:S.durations,opts:S.opts,round:S.round,timers:S.timers,mode:timing.standalone(S.mode)?S.mode:'focus'},
    appearance:{
      theme:saved('theme') || 'coast', clock:saved('clock'), scene:saved('scene') || 'valley',
      motion:saved('motion')!=='off', quiet:readLocal('dlpromo_quiet',false),
      panorama:saved('panorama')==='true',
    },
    goal:dailyGoal(), volume:Number($('#soundVolume').value), metric, sort:$('#taskOrder').value,
    plan:readLocal('dlpromo_plan_v1',null), exams:window.examTimer.store.backup(),
  };
}

function validateBackup(file) {
  const check=valid=>{ if (!valid) throw new Error('Invalid DLPromo backup'); };
  const integer=(v,min,max)=>Number.isSafeInteger(v) && v>=min && v<=max;
  const name=(s,n)=>typeof s==='string' && s.trim() && s.length<=n && !/[\u0000-\u001f\ud800-\udfff]/u.test(s);
  check(file?.kind==='DLPromo.device' && file.version===1 && typeof file.created==='string' && Number.isFinite(Date.parse(file.created)));
  const {timer,appearance:a,plan,exams}=file;
  const {focus,short,long}=timer.durations;
  check(timer.timers===undefined || timing.valid(timer.timers));
  const mode=timer.mode===undefined?'focus':timer.mode;
  check(mode==='focus' || timing.standalone(mode));
  check(integer(focus,1,600) && integer(short,1,120) && integer(long,1,180) && integer(timer.round,0,Number.MAX_SAFE_INTEGER));
  const opts={longEvery:timer.opts.longEvery};
  check(integer(opts.longEvery,1,12));
  for (const k of ['sound','notify','autoShort','autoFocus','pauseHidden','requireReason','wake']) {
    check(typeof timer.opts[k]==='boolean');
    opts[k]=timer.opts[k];
  }
  check(['coast','night','auto','dusk','pixel','constructivist'].includes(a.theme));
  check([null,'standard','typewriter','digital','matrix'].includes(a.clock));
  check(['valley','study','cape','orbit','daily'].includes(a.scene));
  check(typeof a.motion==='boolean' && typeof a.quiet==='boolean');
  check(a.panorama===undefined || typeof a.panorama==='boolean');
  check(integer(file.goal,1,99) && integer(file.volume,0,100));
  check(['actual','credited'].includes(file.metric) && ['status','time','name','latest'].includes(file.sort));
  let checkedPlan=null;
  if (plan!==null) {
    check(typeof plan.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(plan.date));
    check(new Date(plan.date+'T12:00:00Z').toISOString().slice(0,10)===plan.date);
    check(Array.isArray(plan.items));
    const seen=new Set();
    const items=plan.items.map(item=>{
      check(name(item.name,200) && integer(item.target,1,99) && !seen.has(item.name.trim()));
      seen.add(item.name.trim());
      return {name:item.name.trim(),target:item.target};
    });
    checkedPlan={date:plan.date,items};
  }
  check(Array.isArray(exams));
  const checkedExams=exams.map(row=>{
    const {duration,used,alerts=[]}=row;
    check(name(row.name,100) && integer(duration,60000,86400000) && duration%60000===0);
    check(Number.isFinite(used) && used>=0 && used<=duration);
    check(Array.isArray(alerts) && alerts.length<=8 && alerts.every(v=>integer(v,1,1439) && v*60000<duration));
    return {name:row.name.trim(),duration,used,alerts:[...new Set(alerts)].sort((a,b)=>b-a)};
  });
  return {
    tomato_settings:JSON.stringify({durations:{focus,short,long},opts,round:timer.round,mode,timers:timing.settings(timer.timers)}),
    dlpromo_theme:a.theme,dlpromo_clock:a.clock,dlpromo_scene:a.scene,dlpromo_motion:a.motion?'on':'off',
    dlpromo_quiet:String(a.quiet),dlpromo_goal:String(file.goal),dlpromo_volume:String(file.volume),
    dlpromo_panorama:String(!!a.panorama),
    pomo_metric:file.metric,dlpromo_task_sort:JSON.stringify(file.sort),
    dlpromo_plan_v1:checkedPlan?JSON.stringify(checkedPlan):null,
    dlpromo_exams_v1:JSON.stringify(checkedExams),
  };
}

function writeDeviceData(values) {
  const before=Object.entries(values).map(([key])=>[key,localStorage.getItem(key)]);
  const set=([key,value])=>value===null ? localStorage.removeItem(key) : localStorage.setItem(key,value);
  const changed=Object.entries(values).filter(([,value],i)=>value!==before[i][1]);
  // 先写入能释放空间的字段。失败时仅回滚本次已写入的部分。
  const prior=new Map(before);
  const growth=([k,v])=>(v?.length || 0)-(prior.get(k)?.length || 0);
  changed.sort((a,b)=>growth(a)-growth(b));
  const undo=[];
  try {
    for (const entry of changed) {
      set(entry);
      undo.push([entry[0],prior.get(entry[0])]);
    }
  } catch (error) {
    for (const entry of undo.reverse()) set(entry);
    throw error;
  }
}

(()=>{
  const input=$('#backupInput'),review=$('#backupReview'),error=$('#backupError');
  let staged=null, version=0;
  const fail=message=>{ error.hidden=false;error.textContent=message; };
  function reset() {
    version++;
    input.value='';
    staged=null;
    review.hidden=error.hidden=true;
  }
  function download(prefix='本机') {
    const snapshot=deviceSnapshot();
    validateBackup(snapshot);
    const text=JSON.stringify(snapshot,null,2);
    return downloadFile(new Blob([text],{type:'application/json'}),'DLPromo-'+prefix+'备份-'+fmtDate(new Date())+'.json');
  }
  $('#deviceBackup').onclick=()=>{reset();openModal('backupModal');};
  $('#backupSave').onclick=()=>{
    try { download(); }
    catch (_) { fail('备份失败，请检查本机数据和浏览器存储权限。'); }
  };
  $('#backupChoose').onclick=()=>{reset();input.click();};
  input.onchange=async()=>{
    const id=version, file=input.files[0];
    if (!file) return;
    if (file.size>8*1024*1024) {fail('备份文件过大，请选择小于 8 MB 的本机备份。');return;}
    try {
      const data=JSON.parse(await file.text());
      if (version!==id) return;
      staged=validateBackup(data);
      const created=fmtDT(new Date(data.created));
      $('#backupSummary').textContent=created+' 的备份，包含 '+(data.plan?.items.length || 0)
        +' 项计划和 '+data.exams.length+' 场考试，每日目标 '+data.goal+' 个番茄。';
      review.hidden=false;
      $('#backupApply').focus();
    } catch (_) { if (version===id) fail('文件格式或内容无效，请选择 DLPromo 导出的本机备份。'); }
  };
  function canRestore() {
    if (S.startedAt || saving || readLocal(TIMER_KEY,null)?.startedAt || window.examTimer.running) {
      fail('先结束当前计时，并暂停考试，再恢复备份。');return false;
    }
    return true;
  }
  $('#backupApply').onclick=async()=>{
    if (!staged || !canRestore()) return;
    try {
      const id=version;
      // On Android the document picker is asynchronous. Never replace
      // preferences if saving the safety copy failed or was cancelled.
      const saved=await download('恢复前');
      if (id!==version || !staged || !$('#backupModal').classList.contains('open')) return;
      if (saved===false) { fail('未保存恢复前的备份，已取消恢复。'); return; }
      if (!canRestore()) return;
      const exams=window.examTimer.store.withImported(JSON.parse(staged.dlpromo_exams_v1));
      writeDeviceData({...staged,dlpromo_exams_v1:exams});
      location.reload();
    } catch (_) { fail('恢复未完成。请检查浏览器存储空间，保留恢复前的备份。'); }
  };
})();
