/* 计时设置以秒为单位，提醒以分钟为单位。分段和暂停保留毫秒精度。 */
const timing = (() => {
  const names = {focus:'专注', countup:'正计时', countdown:'倒计时', interval:'间歇', short:'短休', long:'长休'};
  const defaults = {reminder:0, countdown:600, work:1500, rest:300, rounds:4};
  const standalone = mode => ['countup','countdown','interval'].includes(mode);
  const isBreak = mode => mode==='short' || mode==='long';
  const between = (value,min,max) => Number.isSafeInteger(value) && value>=min && value<=max;

  function valid(t) {
    return between(t?.reminder,0,600) && between(t.countdown,1,36000) &&
      between(t.work,1,36000) && between(t.rest,1,3600) && between(t.rounds,2,20) &&
      t.work*t.rounds<=36000;
  }
  function settings(t) {
    if (!valid(t)) return {...defaults};
    const {reminder,countdown,work,rest,rounds}=t;
    return {reminder,countdown,work,rest,rounds};
  }
  function duration(mode,durations,t) {
    if (mode==='countup') return 0; // 无截止时间
    if (mode==='countdown') return t.countdown;
    if (mode==='interval') return t.work*t.rounds+t.rest*(t.rounds-1);
    return durations[mode]*60;
  }
  function format(seconds) {
    const pad = n=>String(n).padStart(2,'0');
    const hours=Math.floor(seconds/3600);
    return (hours?pad(hours)+':':'')+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60);
  }
  function splitTime(ms) {
    return format(Math.floor(ms/1000))+'.'+String(Math.floor(ms%1000/10)).padStart(2,'0');
  }

  // 从整组的用时直接定位阶段，后台节流或恢复时不逐段补跑，也不把休息计入专注。
  function interval(t,elapsed) {
    const period=t.work+t.rest;
    const index=Math.min(t.rounds-1,Math.floor(elapsed/period));
    const offset=elapsed-index*period;
    const resting=offset>=t.work && index<t.rounds-1;
    return {
      round:index+1, resting, work:index*t.work+Math.min(offset,t.work),
      remaining:Math.max(0,Math.ceil((resting?period:t.work)-offset)),
    };
  }
  function face(state) {
    const {mode,timers,total,remain}=state;
    if (mode==='interval') {
      const part=interval(timers,total-remain);
      const label=part.resting?'休息':'专注';
      return {text:format(part.remaining), label, detail:label+' · '+part.round+' / '+timers.rounds, ...part};
    }
    const label=names[mode];
    const seconds=mode==='countup'?state.counted:remain;
    // 经典番茄沿用分钟显示，如 90:00。
    const text=standalone(mode)?format(seconds):String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
    return {text,label,detail:label};
  }
  function milestone(mode,t,previous,elapsed) {
    if (mode==='countup' && t.reminder) {
      const step=t.reminder*60;
      const index=Math.floor(elapsed/step);
      if (index>Math.floor(previous/step)) return '已计时 '+(index*t.reminder)+' 分钟';
    }
    if (mode==='interval' && elapsed<duration(mode,null,t)) {
      const a=interval(t,previous), b=interval(t,elapsed);
      if (a.round!==b.round || a.resting!==b.resting)
        return b.resting?'第 '+b.round+' 轮结束，休息 '+format(b.remaining):'开始第 '+b.round+' / '+t.rounds+' 轮专注';
    }
    return '';
  }
  function restoreLaps(values,elapsedMs) {
    if (!Array.isArray(values)) return [];
    const laps=[];
    for (const ms of values) {
      if (between(ms,(laps.at(-1) || 0)+1,elapsedMs)) laps.push(ms);
    }
    return laps;
  }
  return {names,standalone,isBreak,valid,settings,duration,format,splitTime,interval,face,milestone,restoreLaps};
})();
