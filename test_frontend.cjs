// Run with: node --test test_frontend.cjs. No browser or npm dependencies required.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname+'/static/app.js','utf8');
const features = fs.readFileSync(__dirname+'/static/features.js','utf8');
const timingSource = fs.readFileSync(__dirname+'/static/timing.js','utf8');
function setup(names) {
  const data = new Map(), elements = new Map();
  const ctx = {console, Date, Math, JSON, Promise, globalThis: {},
    localStorage: {getItem:k=>data.get(k)||null, setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k)},
    $: k=>{if(!elements.has(k)) elements.set(k,{value:'',innerHTML:''});return elements.get(k)},
    readLocal:(k,f)=>{try{return JSON.parse(data.get(k))??f}catch(_){return f}},
    updateSyncStatus(){}, renderRecords(){}, loadTasks:async()=>{},
    document:{dispatchEvent(){}},Event,
    saveSettings(){}, render(){}, syncWakeLock(){}, stopKeepalive(){}, closeProgressNotif(){},
    clearMediaSession(){}, closeModal(){}, openModal(){}, toast(){},
    loadRecords:async()=>{}, loadStats:async()=>{}, refreshAll(){}, startTimer(){},
    autoSettleDone(){}, fmtHM:String, escapeHtml:String, fmtDT:d=>d.toISOString()};
  vm.createContext(ctx);
  vm.runInContext(timingSource+'\nconst MODES=timing.names;',ctx);
  vm.runInContext("let S, saving=false, flushing=null, syncError=''; const TIMER_KEY='timer', TIMER_OWNER='first', PENDING_KEY='queue';",ctx);
  for(const name of ['storeImportant','syncExclusive']) {
    const match=new RegExp('function '+name+'\\(').exec(features);
    vm.runInContext(features.slice(match.index,features.indexOf('\n}',match.index)+2),ctx);
  }
  const deps=['timerConflict','clearTimerState','clockProgress'];
  if (names.includes('saveRecord')) deps.push('flushQueue');
  for(const name of new Set([...deps,...names])) {
    const match = new RegExp('(?:async )?function '+name+'\\(').exec(source);
    const start=match.index, end=source.indexOf('\n}',start)+2;
    vm.runInContext(source.slice(start,end),ctx);
  }
  ctx.state = value=>vm.runInContext(value,ctx);
  return {ctx,data};
}
test('concurrent sync and queue append preserve exactly one upload per session',async()=>{
  const {ctx,data}=setup(['newSessionId','flushQueue']);
  data.set('queue',JSON.stringify([{session_id:'one'}]));
  let posts=0,release;
  ctx.api=async()=>{posts++;await new Promise(r=>release=r);return {ok:true}};
  const a=ctx.flushQueue(), b=ctx.flushQueue();
  data.set('queue',JSON.stringify([{session_id:'one'},{session_id:'two'}]));
  release();await Promise.all([a,b]);
  assert.equal(posts,1);
  assert.equal(JSON.parse(data.get('queue'))[0].session_id,'two');
});
test('retry keeps the generated ID for old offline records',async()=>{
  const {ctx,data}=setup(['newSessionId','flushQueue']);
  data.set('queue',JSON.stringify([{kind:'done'}]));
  const ids=[];ctx.api=async(_,{body})=>{ids.push(body.session_id);return {ok:ids.length>1}};
  await ctx.flushQueue();await ctx.flushQueue();
  assert.ok(ids[0]);assert.equal(ids[0],ids[1]);assert.equal(data.has('queue'),false);
});
test('offline settlement advances the round and clears its timer snapshot',async()=>{
  const {ctx,data}=setup(['newSessionId','queueRecord','saveRecord','afterRecord','saveTimerState']);
  ctx.state("S={sessionId:'round-one',startedAt:new Date(),acc:10,segStart:null,round:0,durations:{short:5,long:15},opts:{}};");
  ctx.api=async()=>({ok:false,error:'无法连接后端'});
  data.set('timer','old snapshot');
  await ctx.saveRecord('done',25,25,'');
  assert.equal(ctx.state('S.mode'),'short');assert.equal(ctx.state('S.round'),1);
  assert.equal(ctx.state('S.startedAt'),null);assert.equal(data.has('timer'),false);
  assert.equal(JSON.parse(data.get('queue'))[0].session_id,'round-one');
});
test('restoration includes the running segment and retains the session ID',()=>{
  for(const legacy of [false,true]) {
    const {ctx,data}=setup(['newSessionId','maybeResume','saveTimerState']);
    const now=Date.now();ctx.Date={now:()=>now};
    // Use the real Date constructor with a deterministic now method.
    ctx.Date=class extends Date {static now(){return now}};
    ctx.state("S={durations:{focus:25},running:false,segStart:null};");
    const snap={mode:'focus',total:1500,remain:1380,running:true,endAt:now+1080000,
      acc:120,startedAt:now-420000,sessionId:'restored',round:0,task:'task'};
    if(!legacy)snap.segStart=now-300000;
    data.set('timer',JSON.stringify(snap));ctx.maybeResume();
    assert.equal(ctx.state('S.acc'),420);assert.equal(ctx.state('S.remain'),1080);
    assert.equal(ctx.state('S.sessionId'),'restored');
    assert.equal(JSON.parse(data.get('timer')).running,false);
  }
});

test('Android uses the local API without a network request and defers failed writes',async()=>{
  const {ctx}=setup(['api']);
  const calls=[], states=[];
  ctx.setNet=ok=>states.push(ok);
  ctx.fetch=()=>assert.fail('local requests must not reach the network');
  ctx.dlAndroid=ctx.globalThis.dlAndroid={local:true,request:async(action,request)=>{
    calls.push([action,request.method,request.path,request.body]);
    return calls.length===1 ? {ok:true,data:[]} : false;
  }};
  assert.equal((await ctx.api('/api/records?limit=10')).ok,true);
  const body={name:'阅读',target_pomos:2};
  const result=await ctx.api('/api/tasks',{method:'PUT',body});
  assert.equal(result.ok,false);
  assert.equal(result.retryable,true);
  assert.deepEqual(calls,[['api','GET','/api/records?limit=10',undefined],['api','PUT','/api/tasks',body]]);
  assert.deepEqual(states,[true,false]);
});

test('Android app blocking follows the running work timer independently of notification access',()=>{
  const {ctx}=setup([]);
  const script=fs.readFileSync(__dirname+'/android/app/src/main/assets/android/device.js','utf8');
  const start=script.indexOf('function update(');
  const messages=[];
  ctx.send=(action,value)=>{assert.equal(action,'state');messages.push(value)};
  ctx.wantsWakeLock=()=>false;
  ctx.state("let host={}, initialized=true, exiting=false, fsActive=false, granted=false, lastState='';"+
    "S={sessionId:'test',mode:'focus',running:true,startedAt:1000,segStart:2000,acc:1,total:60,remain:59,endAt:61000,"+
    "timers:timing.settings(),opts:{notify:false,sound:false}};"+script.slice(start,script.indexOf('\n  }',start)+4));
  function change(code) {ctx.state(code+';update(true)');return messages.at(-1)}
  assert.equal(change('').focus,null);
  const active=change('host.focusOverlay=true');
  assert.equal(active.timer,null);
  assert.equal(active.focus.start,1000);
  assert.equal(active.focus.end,61000);
  assert.equal(change('S.mode="interval"').focus.mode,'interval');
  assert.equal(change('S.mode="short"').focus,null);
  assert.equal(change('S.mode="countup"; S.total=S.endAt=0').focus.mode,'countup');
  assert.equal(change('S.running=false').focus,null);
  const alerts=change('S.opts.notify=granted=S.running=true;host.focusOverlay=false');
  assert.equal(alerts.timer.mode,'countup');
  assert.equal(alerts.focus,null);
  assert.equal(change('host.focusOverlay=exiting=true').focus,null);
});

test('Android keeps focus running on Home only while the focus overlay overrides pause on hide',()=>{
  const {ctx}=setup(['focusInProgress','onPageHidden']);
  ctx.state("let exiting=false; S={mode:'focus',startedAt:new Date(),running:true,total:60,remain:42,opts:{pauseHidden:true}}");
  let pauses=0;
  ctx.pauseTimer=()=>{pauses++;return false};
  ctx.globalThis.dlAndroid={focusOverlay:true};
  ctx.onPageHidden();
  assert.equal(pauses,0);
  assert.equal(ctx.state('S.opts.pauseHidden'),true);
  ctx.globalThis.dlAndroid.focusOverlay=false;
  ctx.onPageHidden();
  assert.equal(pauses,1);
  delete ctx.globalThis.dlAndroid;
  ctx.onPageHidden();
  assert.equal(pauses,2);
});

test('Android reclaims a lost timer owner and resumes only a permitted running timer',()=>{
  for(const [mode,running,pauseHidden,resume] of [
    ['countdown',true,true,true],['countdown',false,true,false],
    ['focus',true,true,false],['focus',true,false,true],['short',true,true,true]
  ]) {
    const {ctx,data}=setup(['maybeResume','saveTimerState','showOtherTimer']);
    const now=Date.now();
    ctx.Date=class extends Date {static now(){return now}};
    ctx.globalThis.dlAndroid={};
    ctx.state('S={durations:{focus:25,short:5},running:false,opts:{pauseHidden:'+pauseHidden+'}}');
    const duration=mode==='focus'?1500:mode==='short'?300:600;
    data.set('timer',JSON.stringify({mode,running,owner:'old-process',sessionId:'recover',
      startedAt:now-30000,segStart:now-30000,endAt:now+(duration-30)*1000,
      remain:running?duration:duration-30,acc:running?0:30}));
    let starts=0,dialog;
    ctx.startTimer=()=>starts++;
    ctx.openModal=id=>dialog=id;
    ctx.maybeResume(true);
    assert.equal(ctx.state('S.remain'),duration-30);
    assert.equal(JSON.parse(data.get('timer')).owner,'first');
    assert.equal(starts,resume?1:0);
    assert.equal(dialog,resume?undefined:'resumeModal');
  }
});

test('clearing site data during Android sign-out lets the profile switch finish',()=>{
  const {ctx}=setup([]);
  let onStorage, reloads=0;
  ctx.window={addEventListener:(type,fn)=>{if(type==='storage')onStorage=fn}};
  ctx.location={reload:()=>reloads++};
  ctx.state('let exiting=false; S={running:true,startedAt:new Date()}');
  ctx.state(source.slice(source.indexOf("window.addEventListener('storage'"),source.indexOf("window.addEventListener('pageshow'")));
  ctx.globalThis.dlAndroid={loggingOut:true};
  onStorage({key:null});
  assert.equal(reloads,0);
  assert.equal(ctx.state('exiting && !S.running && !S.startedAt'),true);
  delete ctx.globalThis.dlAndroid;
  onStorage({key:null});
  assert.equal(reloads,1);
});

test('timer settings enforce second precision and bounded focus totals',()=>{
  const t=setup([]).ctx.state('timing');
  const valid={reminder:600,countdown:36000,work:1800,rest:3600,rounds:20};
  assert.ok(t.valid(valid));
  assert.ok(t.valid({reminder:0,countdown:1,work:1,rest:1,rounds:2}));
  for (const invalid of [{reminder:-1},{countdown:0},{countdown:36001},{work:1801},
    {work:0},{rest:3601},{rest:1.5},{rounds:1},{rounds:21}]) {
    const broken={...valid,...invalid};
    assert.equal(t.valid(broken),false);
    assert.deepEqual(t.settings(broken),t.settings());
  }
  assert.equal(t.duration('countup',null,valid),0);
  assert.equal(t.format(36000),'10:00:00');
  assert.equal(t.splitTime(3601239),'01:00:01.23');
  assert.equal(t.face({mode:'focus',remain:5400}).text,'90:00');
  assert.equal(t.milestone('countup',valid,35999,36000),'已计时 600 分钟');
  assert.equal(t.milestone('countup',valid,36000,36001),'');
  assert.equal(t.milestone('countup',{reminder:1},55,182),'已计时 3 分钟');
  assert.equal(t.milestone('countup',{reminder:0},0,36000),'');
});

test('intervals locate a round directly, exclude breaks and stop after the last work period',()=>{
  const t=setup([]).ctx.state('timing');
  const plan={work:45,rest:15,rounds:3};
  const total=t.duration('interval',null,plan);
  assert.equal(total,165);
  for (const [elapsed,round,resting,remaining,work] of [
    [0,1,false,45,0],[44.5,1,false,1,44.5],[45,1,true,15,45],[59.9,1,true,1,45],
    [60,2,false,45,45],[105,2,true,15,90],[140,3,false,25,110],[165,3,false,0,135],
    [1000,3,false,0,135],
  ]) assert.deepEqual({...t.interval(plan,elapsed)},{round,resting,remaining,work});
  assert.match(t.milestone('interval',plan,44,46),/休息 00:14/);
  assert.match(t.milestone('interval',plan,44,125),/第 3 \/ 3 轮专注/);
  assert.equal(t.milestone('interval',plan,125,164),'');
  assert.equal(t.milestone('interval',plan,164,165),'');
});

test('paused and running count-up snapshots restore precise time and ordered splits',()=>{
  for (const running of [true,false]) {
    const {ctx,data}=setup(['newSessionId','maybeResume','saveTimerState']);
    const now=Date.now();
    ctx.Date=class extends Date {static now(){return now}};
    ctx.state("S={running:false,startedAt:null,segStart:null};");
    const snap={mode:'countup',running,startedAt:now-90000,acc:1.125,segStart:now-58875,
      laps:[0,-1,800,800,400,1125,43000,'50000',125000],sessionId:'count-up',note:'保留'};
    data.set('timer',JSON.stringify(snap));
    ctx.maybeResume();
    assert.equal(ctx.state('S.acc'),running?60:1.125);
    assert.equal(ctx.state('S.counted'),running?60:1);
    assert.equal(ctx.state('S.note'),'保留');
    const restored=JSON.parse(data.get('timer'));
    assert.equal(restored.running,false);
    assert.equal(restored.total,0);
    assert.deepEqual(restored.laps,running?[800,1125,43000]:[800,1125]);
    assert.match(ctx.$('#resumeInfo').innerHTML,running?/已用 01:00/:/已用 00:01/);
  }
});

test('an expired independent countdown retains its deadline and waits for a save decision',()=>{
  const {ctx,data}=setup(['maybeResume','saveTimerState']);
  const endAt=Date.now()-30000;
  ctx.state("S={running:false,segStart:null};");
  const timers={...ctx.state('timing.settings()'),countdown:73};
  const snap={mode:'countdown',running:true,sessionId:'down',timers,startedAt:endAt-73000,
    endAt,segStart:endAt-73000,remain:73,acc:0};
  data.set('timer',JSON.stringify(snap));
  let results=0;
  ctx.timerTools={result:()=>results++};
  ctx.maybeResume();
  ctx.maybeResume();
  assert.equal(results,1);
  const restored=JSON.parse(data.get('timer'));
  assert.equal(restored.stoppedAt,endAt);
  assert.equal(restored.running,false);
  assert.equal(restored.acc,73);
  assert.equal(restored.remain,0);
  assert.equal(data.has('queue'),false);
});

test('early skip retains actual runtime rather than the planned minutes',()=>{
  const {ctx}=setup(['recordSkip']);
  ctx.state("let PENDING={planned:25,elapsedMin:3};");
  let payload;ctx.saveRecord=(...args)=>{payload=args};
  ctx.recordSkip();assert.deepEqual(payload,['skip',25,3,'']);
});

function featureSetup(names) {
  const {ctx,data}=setup([]);
  const features=fs.readFileSync(__dirname+'/static/features.js','utf8');
  vm.runInContext("let TASKS=[], AUX_QUEUE_KEY='aux', auxFlushing=null;",ctx);
  ctx.newSessionId=(()=>{let n=0;return ()=>String(++n)})();
  ctx.updateTaskList=()=>{};ctx.loadFeatures=async()=>{};
  ctx.loadQuit=async()=>{};ctx.renderQuitHeatmap=async()=>{};
  for(const name of names) {
    const match=new RegExp('(?:async )?function '+name+'\\(').exec(features);
    vm.runInContext(features.slice(match.index,features.indexOf('\n}',match.index)+2),ctx);
  }
  return {ctx,data};
}
test('offline goals keep the latest edit and overlay the cached task map',()=>{
  const {ctx,data}=featureSetup(['readLocal','queueAux','taskView']);
  ctx.state("TASKS=[{name:'report',target_pomos:2,completed_pomos:1}];");
  ctx.queueAux('task',{name:'report',target_pomos:4},'PUT');
  ctx.queueAux('task',{name:'report',target_pomos:6},'PUT');
  assert.equal(JSON.parse(data.get('aux')).length,1);
  assert.equal(ctx.taskView()[0].target_pomos,6);
  ctx.queueAux('task',{name:'report'},'DELETE');
  assert.equal(ctx.taskView()[0].target_pomos,null);
  assert.equal(ctx.taskView()[0].completed_pomos,1);
});
test('reason saved during in-flight initial quit upload is not lost',async()=>{
  const {ctx,data}=featureSetup(['readLocal','queueAux','flushAuxQueue']);
  ctx.queueAux('quit',{event_id:'quit1',quit_at:'2026-10-11 14:00:00',reason:''});
  let release;ctx.api=async()=>{await new Promise(r=>release=r);return {ok:true}};
  const upload=ctx.flushAuxQueue();
  ctx.queueAux('quit',{event_id:'quit1',quit_at:'2026-10-11 14:00:00',reason:'电话'});
  release();await upload;
  assert.equal(JSON.parse(data.get('aux'))[0].payload.reason,'电话');
});
test('record is durable before the network response arrives',async()=>{
  const {ctx,data}=setup(['newSessionId','queueRecord','saveRecord','afterRecord','saveTimerState']);
  ctx.state("S={sessionId:'durable',startedAt:new Date(),acc:10,segStart:null,round:0,durations:{short:5,long:15},opts:{}};");
  let release;ctx.api=async()=>{await new Promise(r=>release=r);return {ok:true}};
  const save=ctx.saveRecord('skip',25,3,'');
  assert.equal(JSON.parse(data.get('queue'))[0].actual_minutes,3);
  release();await save;
  assert.equal(data.has('queue'),false);
  assert.equal(ctx.state('S.round'),1);
});
test('reload during settlement does not restore an already queued session',()=>{
  const {ctx,data}=setup(['maybeResume','afterRecord','saveTimerState']);
  ctx.state("S={round:0,durations:{short:5,long:15},opts:{},running:false};");
  data.set('timer',JSON.stringify({sessionId:'settled',startedAt:Date.now(),round:2}));
  data.set('queue',JSON.stringify([{session_id:'settled',kind:'skip'}]));
  ctx.maybeResume();
  assert.equal(ctx.state('S.round'),3);
  assert.equal(ctx.state('S.mode'),'short');
  assert.equal(data.has('timer'),false);
});

test('an idle or older tab cannot overwrite or clear the current owner’s snapshot',()=>{
  const {ctx,data}=setup(['saveTimerState']);
  const active=JSON.stringify({sessionId:'second-run',owner:'second',startedAt:Date.now()});
  data.set('timer',active);
  ctx.state("S={startedAt:null,sessionId:null};");
  ctx.saveTimerState();
  assert.equal(data.get('timer'),active);
  ctx.state("S={startedAt:new Date(),sessionId:'second-run'};");
  assert.equal(ctx.saveTimerState(),false);
  ctx.clearTimerState('second-run');
  assert.equal(data.get('timer'),active);
});

test('a durable note and per-round extension survive a temporary service error',async()=>{
  const {ctx,data}=setup(['newSessionId','queueRecord','afterRecord','saveRecord']);
  ctx.state("S={startedAt:new Date(),mode:'focus',note:'笔记',sessionId:'unique',round:3,opts:{longEvery:4},durations:{focus:25,long:20,short:5}}");
  ctx.api=async()=>({ok:false,retryable:true,error:'暂不可用'});
  await ctx.saveRecord('done',30,30,'');
  const queued=JSON.parse(data.get('queue'));
  assert.equal(queued[0].reason,'笔记');
  assert.equal(queued[0].planned_minutes,30);
  assert.equal(ctx.state('S.mode'),'long');
  assert.equal(ctx.state('S.note'),'');
  assert.equal(ctx.state('S.durations.focus'),25);
  ctx.api=async()=>({ok:true});
  await ctx.flushQueue();
  assert.equal(data.has('queue'),false);
  assert.equal(ctx.state('S.round'),4);
});

test('if local persistence fails, leave the interrupted session available for retry',async()=>{
  const {ctx,data}=setup(['newSessionId','queueRecord','afterRecord','saveRecord']);
  ctx.state("S={mode:'focus',sessionId:'ongoing',startedAt:new Date(),round:1,note:'unfinished'}");
  ctx.localStorage.setItem=()=>{throw new Error('storage unavailable');};
  let posts=0;
  ctx.api=async()=>{posts++;return {ok:true};};
  await ctx.saveRecord('done',25,25,'');
  assert.equal(posts,0);
  assert.equal(ctx.state('S.sessionId'),'ongoing');
  assert.equal(ctx.state('S.note'),'unfinished');
  assert.equal(ctx.state('saving'),false);
  assert.equal(data.has('queue'),false);
});

function logic(file,...names) {
  const code=fs.readFileSync(__dirname+'/static/'+file,'utf8');
  const ctx=vm.createContext({URLSearchParams});
  for (const name of names) {
    const start=code.indexOf('function '+name+'(');
    assert.notEqual(start,-1,name);
    vm.runInContext(code.slice(start,code.indexOf('\n}',start)+2),ctx);
  }
  return ctx;
}

test('exact unnamed tasks, midnight and literal search behave the same offline and online',()=>{
  const {recordParams,matchesRecord}=logic('archive.js','recordParams','matchesRecord');
  const f={kind:'skip',task:'',date:'2026-05-12',to:'2026-05-15',hour:0,q:'%_B'};
  const params=recordParams(f);
  assert.equal(params.get('task'),'');
  assert.equal(params.get('hour'),'0');
  assert.equal(params.get('q'),'%_B');
  assert.equal(params.get('to'),f.to);
  const r={kind:'skip',task:'',reason:'A%_b',start_at:'2026-05-15 00:22:30',end_at:'2026-05-15 00:40:00'};
  assert.ok(matchesRecord(r,f));
  assert.equal(matchesRecord({...r,task:'named'},f),false);
  assert.equal(matchesRecord({...r,reason:'Abc'},f),false);
  assert.equal(matchesRecord({...r,start_at:'2026-05-15 10:00:00'},f),false);
  assert.equal(matchesRecord({...r,end_at:'2026-05-16 00:00:00'},f),false);
});

test('hourly and task summaries agree under either time metric',()=>{
  const {groupFocus}=logic('report.js','groupFocus');
  const rows=[{task:'',hour:0,count:1,minutes:0,actual_minutes:10},
    {task:'reading',hour:0,count:2,minutes:35,actual_minutes:7},
    {task:'reading',hour:9,count:1,minutes:25,actual_minutes:25}];
  for (const [key,minutes,peak] of [['minutes',60,0],['actual_minutes',42,9]]) {
    const result=groupFocus(rows,key);
    assert.equal(result.peak.hour,peak);
    assert.equal(result.hours.length,24);
    assert.equal(result.total,minutes);
    assert.equal(result.tasks.reduce((n,t)=>n+t.minutes,0),minutes);
    assert.equal(result.hours.reduce((n,t)=>n+t.minutes,0),minutes);
  }
});

test('exam reminders deduplicate, validate and only sound on threshold crossing',()=>{
  const {examMilestones,crossedMilestone}=logic('exams.js','examMilestones','crossedMilestone');
  const duration=90*60000;
  const alerts=examMilestones('15，30、15 5',duration);
  assert.deepEqual([...alerts],[30,15,5]);
  assert.deepEqual([...examMilestones('',duration)],[]);
  for (const bad of ['0','90','33.1','-5','5x','1,2,3,4,5,6,7,8,9']) assert.equal(examMilestones(bad,duration),null);
  const exam={alerts,duration,used:60*60000+300};
  assert.equal(crossedMilestone(exam,30*60000+50),30);
  assert.equal(crossedMilestone(exam,30*60000),undefined);
  assert.equal(crossedMilestone({...exam,used:86*60000},30*60000+1),5);
});

test('device restore rolls back already-written preferences when the quota is hit',()=>{
  const ctx=logic('backup.js','writeDeviceData');
  const memory=new Map([['first','longer value'],['untouched','abc']]);
  ctx.localStorage={getItem:k=>memory.get(k)??null,removeItem:k=>memory.delete(k),setItem:(k,v)=>{
    if(k==='fail') throw new Error('quota'); memory.set(k,v);
  }};
  assert.throws(()=>ctx.writeDeviceData({first:'x',created:'y',fail:'new value'}));
  assert.equal(memory.get('first'),'longer value');
  assert.equal(memory.get('untouched'),'abc');
  assert.equal(memory.size,2);
});

test('exam acknowledgements cannot roll back a newer pending checkpoint',()=>{
  const store=logic('exam-sync.js','sameExam','examValues','pendingExam','newExam','mergeExam');
  let n=0;
  store.newSessionId=()=>String(++n);
  const start={id:'a',revision:2,generation:'first',name:'数学',duration:3600000,used:2000,alerts:[10]};
  const sent=store.pendingExam({...start,used:13000},start);
  const current=store.pendingExam({...start,used:25000},sent);
  const acknowledged={...start,revision:3,used:13000,operation:sent.operation};
  const result=store.mergeExam(current,acknowledged,sent);
  assert.equal(result.row.revision,3);
  assert.equal(result.row.used,25000);
  assert.equal(result.row.base.used,13000);
  assert.equal(store.mergeExam(result.row,acknowledged).row,result.row);
  const erased={id:'a',revision:4,deleted:true,operation:'remote'};
  assert.equal(store.mergeExam(current,erased).row,null);
});

test('exam edits merge independent fields and retain a copy for conflicting names',()=>{
  const store=logic('exam-sync.js','sameExam','examValues','pendingExam','newExam','mergeExam');
  let n=0;
  store.newSessionId=()=>String(++n);
  const start={id:'exam',revision:1,generation:'first',name:'地理',duration:7200000,used:60000,alerts:[]};
  const local=store.pendingExam({...start,name:'地理卷一'},start);
  const remote={...start,revision:2,operation:'other',used:100000,alerts:[10]};
  const combined=store.mergeExam(local,remote);
  assert.equal(combined.row.name,'地理卷一');
  assert.equal(combined.row.used,100000);
  assert.deepEqual([...combined.row.alerts],[10]);
  const collision=store.mergeExam(local,{...remote,name:'地理期末'});
  assert.equal(collision.row.name,'地理期末');
  assert.equal(collision.copy.name,'地理卷一 · 本机副本');
  assert.notEqual(collision.copy.id,'exam');
  const staleDelete=store.mergeExam(store.pendingExam({id:'exam',deleted:true},start),remote);
  assert.equal(staleDelete.row.used,100000);
  assert.ok(staleDelete.notice);
});

function audioStub(sampleRate=48000) {
  const sources=[],oscillators=[],gains=[];
  const param=()=>({value:0,setTargetAtTime(value){this.value=value}});
  const node=()=>({connect(target){this.target=target;return target},
    disconnect(){this.disconnected=true;},start(){this.started=true;},stop(){this.stopped=true;}});
  const audio={sampleRate,currentTime:0,destination:{},
    createBuffer(channels,length){
      const data=Array.from({length:channels},()=>new Float32Array(length));
      return {length,numberOfChannels:channels,getChannelData:channel=>data[channel]};
    },
    createBufferSource(){const n=node();sources.push(n);return n},
    createOscillator(){const n={...node(),frequency:param()};oscillators.push(n);return n},
    createGain(){const n={...node(),gain:param()};gains.push(n);return n},
    createBiquadFilter(){return {...node(),frequency:param()}}
  };
  return {audio,sources,oscillators,gains};
}

test('focus start, pause and resume use only zero PCM for keepalive; sound off creates no source',()=>{
  const {ctx}=setup(['startTimer','pauseTimer','startKeepalive','stopKeepalive','actualElapsedSeconds','newSessionId']);
  const {audio,sources,oscillators}=audioStub();
  ctx.ac=()=>audio;ctx.exiting=false;ctx.window={};
  ctx.focusInProgress=()=>false;ctx.notifEnabled=()=>false;ctx.maybeUpdateProgressNotif=()=>{};
  ctx.setInterval=()=>1;ctx.clearInterval=()=>{};ctx.tick=()=>{};ctx.saveTimerState=()=>true;
  ctx.state("let keepaliveSource=null; S={mode:'focus',total:1500,remain:1500,acc:0,opts:{sound:true}}");
  ctx.state('startTimer()');
  assert.equal(ctx.state('S.running'),true);
  assert.equal(sources.length,1);
  assert.equal(oscillators.length,0,'never mix an audible oscillator into focus');
  assert.equal(sources[0].loop,true);
  assert.equal(sources[0].started,true);
  assert.equal(sources[0].target,audio.destination);
  assert.ok(sources[0].buffer.getChannelData(0).every(x=>x===0));
  ctx.state('pauseTimer()');
  assert.equal(sources[0].stopped,true);
  assert.equal(sources[0].disconnected,true);
  ctx.state('startTimer()');
  assert.equal(sources.length,2);
  assert.equal(sources[1].started,true);
  ctx.state('pauseTimer(); S.opts.sound=false; startTimer()');
  assert.equal(sources.length,2);
  assert.equal(ctx.state('S.running'),true);
  ctx.state('pauseTimer()');
});

test('each ambience uses a continuous wrap with no reset of the noise state and retains a nonzero signal',()=>{
  const ctx=logic('desk.js','createAmbienceBuffer');
  function seeded(){
    let n=9171;
    return ()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
  }
  for(const sampleRate of [44100,48000]) {
    const {audio}=audioStub(sampleRate);
    for(const kind of ['sea','rain','brown']) {
      const rawRandom=seeded(),buffer=ctx.createAmbienceBuffer(audio,kind,seeded());
      assert.equal(buffer.length,sampleRate*6);
      assert.equal(buffer.numberOfChannels,2);
      const samples=buffer.getChannelData(0);
      assert.ok(samples.every(Number.isFinite));
      assert.ok(samples.some(x=>Math.abs(x)>.02));
      let previousNoise=0,lastSample=0,nextSample=0;
      for(let i=0;i<=buffer.length;i++){
        const white=rawRandom()*2-1;
        previousNoise=(previousNoise+.02*white)/1.02;
        const value=kind==='rain'?white*.24+previousNoise:previousNoise*2.8+(kind==='sea'?white*.09:0);
        if(i===buffer.length-1) lastSample=value;
        if(i===buffer.length) nextSample=value;
      }
      assert.ok(Math.abs(samples.at(-1)-lastSample)<1e-6);
      assert.ok(Math.abs(samples[0]-nextSample)<1e-6,'loop must begin at the next continuous sample');
      assert.notDeepEqual(samples,buffer.getChannelData(1),'stereo channels remain independent');
    }
  }
});

test('ambience selection, full volume, mute and stop still control only the intended ambience',()=>{
  const ctx=logic('desk.js','createAmbienceBuffer','playAmbience','stopAmbience','setVolume');
  const {audio,sources,oscillators,gains}=audioStub(48000);
  ctx.audio=audio;ctx.ac=()=>audio;ctx.showSound=()=>{};
  ctx.toast=message=>{throw new Error(message)};
  const elements={'#soundVolume':{value:'100'},'#volumeValue':{}};
  ctx.$=key=>elements[key];
  const data=new Map();ctx.localStorage={setItem:(key,value)=>data.set(key,value)};
  vm.runInContext('let ambience=null, AC=audio',ctx);
  ctx.playAmbience('brown');
  assert.equal(sources.length,1);
  assert.equal(oscillators.length,0);
  assert.equal(gains[0].gain.value,.5);
  assert.equal(elements['#volumeValue'].textContent,'100%');
  elements['#soundVolume'].value='0';ctx.setVolume();
  assert.equal(gains[0].gain.value,0);
  assert.equal(data.get('dlpromo_volume'),'0');
  elements['#soundVolume'].value='100';ctx.setVolume();
  ctx.stopAmbience();
  assert.equal(gains[0].gain.value,0);
  assert.equal(sources[0].stopped,true);
  assert.equal(vm.runInContext('ambience',ctx),null);
});
