// 日票只接收日期和汇总数字，不读取记录明细、任务或备注。图片仅在本地生成。
const openTicket=(()=>{
  const canvas=$('#ticketImage'), save=$('#ticketDownload');
  const labels={cape:'晴岬灯塔',valley:'山谷慢车',study:'雪窗书房',orbit:'云海星台'};
  let day, totals, land, night, request=0;
  async function picture(src) {
    const img=new Image();
    img.src='/static/'+src;
    await img.decode();
    return img;
  }
  function draw(art,mark) {
    const c=canvas.getContext('2d');
    const palette={
      valley:['#462f2b','#a94129','#886458','#fff4dc','#28233b'],
      orbit:['#202745','#3f54a2','#5a6083','#edf3ff','#1c2140'],
      coast:['#173e34','#156953','#556d5e','#f7f5e6','#182b3c']
    };
    const [dayInk,dayAccent,dayMuted,dayPaper,nightPaper]=palette[land] || palette.coast;
    const [ink,accent,muted,paper]=night ? ['#ffeacf','#ffcb8a','#c4bacd',nightPaper] : [dayInk,dayAccent,dayMuted,dayPaper];
    const text=(value,x,y,size,weight=550,color=ink,align='left',width=1088)=>{
      c.font=weight+' '+size+'px "DM Sans","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
      c.fillStyle=color;
      c.textAlign=align;
      c.fillText(value,x,y,width);
    };
    c.clearRect(0,0,1200,956);
    c.save();
    c.beginPath();
    c.moveTo(0,0); c.lineTo(1200,0);
    c.arc(1200,687,25,-Math.PI/2,Math.PI/2,true);
    c.lineTo(1200,956);c.lineTo(0,956);
    c.arc(0,687,25,Math.PI/2,-Math.PI/2,true);
    c.closePath(); c.clip();
    c.fillStyle=paper;c.fillRect(0,0,1200,956);
    c.strokeStyle=muted;c.globalAlpha=.45;c.lineWidth=2;
    c.strokeRect(22,22,1156,912);
    c.beginPath();c.moveTo(39,687);c.lineTo(1161,687);c.setLineDash([17,13]);c.lineWidth=4;c.stroke();
    c.globalAlpha=1;c.setLineDash([]);
    c.drawImage(mark,53,47,63,63);
    text('DLPromo',132,95,50,720);
    text('专 注 日 票',1140,93,44,650,ink,'right');
    c.imageSmoothingEnabled=false;
    c.drawImage(art,56,136,1088,400);
    const weekday='星期'+'日一二三四五六'[new Date(day+'T12:00:00').getDay()];
    text(day.replaceAll('-','.'),54,640,76,650);
    text(weekday,503,636,39,550,muted);
    // 像素印章使用当前插图的地名。
    c.save();c.translate(1016,606);c.rotate(-.055);c.strokeStyle=accent;c.lineWidth=4;
    c.strokeRect(-126,-40,252,80);
    c.lineWidth=2;c.strokeRect(-118,-32,236,64);
    text(labels[land],0,14,40,650,accent,'center');
    c.restore();
    const columns=[
      ['计划入账',totals.minutes,'分钟'],
      ['实际投入',totals.actual_minutes,'分钟'],
      ['入账番茄',totals.count-totals.abandons,'个']
    ];
    columns.forEach(([title,value,unit],i)=>{
      const x=64+i*374;
      if (i) {
        c.fillStyle=muted;c.globalAlpha=.38;c.fillRect(x-37,751,2,133);c.globalAlpha=1;
      }
      text(title,x,784,36,500,muted);
      text(String(value),x,884,88,650,accent,'left',225);
      const digits=Math.min(225,c.measureText(String(value)).width);
      text(unit,x+digits+15,881,34,500,ink);
    });
    c.restore();
  }
  async function paint() {
    const id=++request;
    save.disabled=true;
    for (const b of $$('[data-ticket]')) {
      const selected=land===b.dataset.ticket;
      b.setAttribute('aria-pressed',String(selected));
      b.classList.toggle('active',selected);
    }
    $('#ticketNight').setAttribute('aria-pressed',String(night));
    const info=$('#ticketInfo');
    info.textContent='正在绘制…';
    try {
      const [art,mark]=await Promise.all([picture(land+(night?'-night':'')+'.png'),picture('mark.svg'),document.fonts.ready]);
      if (request!==id) return;
      draw(art,mark);
      canvas.setAttribute('aria-label',labels[land]+' · '+day+'，计划入账 '+totals.minutes+' 分钟，实际投入 '+totals.actual_minutes+' 分钟，入账 '+(totals.count-totals.abandons)+' 个番茄');
      const scope=globalThis.dlAndroid?.local?'仅统计本机已保存的记录。':
        offline?'使用最近同步的数据。':'仅统计已同步的记录。';
      info.textContent=scope+'图片不含任务和备注。';
      save.disabled=false;
    } catch (_) {
      if (request!==id) return;
      canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
      info.textContent=globalThis.dlAndroid?'风景暂不可用，请切换风景后重试。':'风景暂不可用，请切换风景或联网后重试。';
    }
  }
  for (const b of $$('[data-ticket]')) b.onclick=()=>{land=b.dataset.ticket;paint();};
  $('#ticketNight').onclick=()=>{night=!night;paint();};
  save.onclick=()=>{
    const name='DLPromo-'+day+'-'+labels[land]+'.png';
    canvas.toBlob(blob=>{
      if (blob) downloadFile(blob,name);
      else toast('图片保存失败，请重试','err');
    },'image/png');
  };
  return (date,{minutes,actual_minutes,count,abandons})=>{
    day=date;
    totals={minutes,actual_minutes,count,abandons};
    land=document.documentElement.dataset.scene;
    night=document.documentElement.dataset.theme==='night';
    openModal('ticketModal');
    paint();
  };
})();
$('#todayTicket').onclick=()=>{
  const date=fmtDate(new Date());
  const daily=STATS?.daily?.find(d=>d.date===date);
  if (daily?.count) openTicket(date,daily);
};
