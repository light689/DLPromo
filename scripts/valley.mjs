// 山谷慢车 · an electric train in the last light of the day.
import { W, begin, save, rand, pick, color, pal, box, oval, line, poly, ridge } from './pixels.mjs';

function sunset(night) {
  const sky = pal('ec947f f4a587 ffb28c ffc38f ffd397 ffe2a1 ffecb0 fff6cb ffffe3',
                  '14183c 1d224a 252e5c 343767 474276 6c5387 92658a c37d8e fea080');
  for (const [i,c] of sky.entries()) {
    box(0,i*13,W,14,c);
    if (i) for(let k=0;k<55;k++) box(rand(0,W),i*13-rand(1,3),rand(3,19),1,c);
  }
  if(night) {
    for(let i=0;i<220;i++){
      const x=rand(0,W),y=rand(1,83);
      box(x,y,1,1,pick([0xffe0bf,0x6b719f,0x8993be,0xfffbcb]));
      if(i%24===0){box(x-1,y,3,1,0xa7bade);box(x,y-1,1,3,0xf9ebc3);}
    }
    line(416,11,-34,13,0x776491);
    line(397,18,-16,6,0xd090ab);
    box(381,24,2,1,0xffe3c2);
  }
  const cloud=pal('e58076 f0997e f39978 ffac78 ffce88 ffe89c fff8c5',
                  '38345a 473d69 534875 615887 94608b ce8297 fba992');
  for(const [x,y,len] of [[197,28,85],[242,47,57],[394,30,55],[460,25,110],[445,51,87],[304,59,34],[210,67,76]]) {
    for(let i=0;i<16;i++){
      const u=rand(0,len), h=rand(1,Math.max(3,Math.floor(u/6)));
      oval(x+u,y-h,rand(5,16),h,cloud[5]);
      oval(x+u+1,y-h-1,rand(6,15),h,cloud[rand(1,3)]);
    }
    for(let i=0;i<43;i++) box(x+rand(-14,len),y+rand(-5,4),rand(2,16),1,pick(cloud.slice(2)));
    box(x+2,y,len-3,1,cloud[6]);
  }
  for(let i=0;i<45;i++) box(rand(160,W),rand(66,93),rand(2,42),1,pick(cloud.slice(3)));
  oval(328,52,22,22,color('ffdf8c','4a4679'));
  oval(328,52,19,19,color('ffefa6','75658e'));
  oval(328,52,17,17,color('fffdd9','fff1c4'));
  if(night) {
    oval(321,46,16,16,0x363867);
    box(349,34,1,5,0xfff6e5);box(347,36,5,1,0xffdcca);
  }
  for(let i=0;i<17;i++) box(rand(284,342),rand(59,71),rand(3,23),1,pick(cloud.slice(4)));
  const birds=color('874c51','c69bc0');
  for(const [x,y,d] of [[362,27,3],[376,23,2],[355,38,2],[275,55,2]]) {
    line(x,y,-d,-d+1,birds);line(x-d,y-d+1,-2,0,birds);
    line(x,y,d,-d,birds);line(x+d,y-d,3,0,birds);
  }
}

function alps() {
  const rock=pal('f5a17f e89a80 d18176 ce7974 b5676e 9c5d69 81536a 654967',
                 'b8738e 97618d 725788 5a4976 493d69 403762 313359 293154');
  const snow=pal('fffdcd fff3b2 ffd297 ffaf82 f3876b d7857d b3676e',
                 'fbe2d0 ccbfdb c497bc 9d82b2 726296 5b5380 3d3d6d');
  ridge([[0,105],[194,63],[236,77],[255,67],[288,81],[311,69],[324,77],[369,51],[443,78],[496,37],[W,61]],rock[1],1);
  // A broken snowy ridge with lit faces to the west and shadowed couloirs.
  function peak(x,y,k,shade) {
    const p=(points,c)=>poly(points.map(([a,b])=>[x+Math.round(a*k),y+Math.round(b*k)]),c);
    p([[-88,80],[-44,34],[-36,32],[-18,16],[-14,10],[-8,8],[0,0],[9,14],[14,15],[32,33],[37,34],[53,52],[74,79]],rock[shade]);
    p([[-83,77],[-44,35],[-37,33],[-14,11],[-7,9],[0,0],[-8,20],[-9,27],[-21,43],[-24,50],[-48,57]],rock[shade-2]);
    p([[-54,44],[-38,33],[-18,15],[-14,10],[-9,9],[0,0],[8,12],[14,15],[19,22],[35,36],[14,26],[21,37],[7,24],[6,36],[-3,22],[-13,32],[-12,25],[-23,32],[-24,29],[-39,39]],snow[2]);
    p([[0,0],[9,14],[14,15],[25,30],[18,26],[5,14],[10,24],[7,23],[3,16],[5,26],[-3,12]],snow[4]);
    p([[-45,38],[-13,10],[-7,8],[0,0],[-4,10],[-10,13],[-13,20],[-18,20],[-28,31],[-24,24]],snow[0]);
    p([[-34,46],[-14,22],[-18,31],[-12,26],[-3,13],[-9,27],[-24,42],[-20,34]],snow[1]);
    p([[1,10],[2,25],[0,22],[0,32],[-4,23]],snow[5]);
    p([[-3,27],[8,54],[-6,40],[-13,41]],rock[shade+1]);
    p([[19,32],[43,54],[35,51],[40,60],[24,47],[30,50]],rock[shade-1]);
    for(let i=0;i<75;i++){
      const a=rand(-43,39);
      const b=rand(Math.floor(Math.abs(a)*.75)+7,51);
      const lit=a<0;
      line(x+k*a,y+k*b,rand(1,6)*(lit?-1:1),rand(1,6),pick(lit?snow.slice(1,5):rock.slice(shade-1,shade+2)));
    }
  }
  peak(267,58,.85,4);peak(369,57,.84,4);peak(470,44,.91,4);peak(414,33,1.05,5);
  for(let i=0;i<58;i++)box(rand(189,W),rand(78,94),rand(2,29),1,pick(rock.slice(1,4)));
  ridge([[0,91],[189,64],[226,76],[268,91],[297,91],[323,99],[355,92],[387,83],[415,91],[460,79],[W,63]],rock[4],1);
  ridge([[0,100],[217,99],[258,101],[300,111],[330,110],[368,99],[410,87],[469,102],[W,56]],rock[5],1);
  ridge([[0,86],[178,65],[242,94],[276,102],[327,118],[372,115],[424,104],[508,75],[W,69]],rock[6],1);
  // Reflected strips of sky at the bottom of the gorge.
  const river=pal('b77973 f1af87 ffc684 ffe19b fff6cc','483f6a 665483 90729a b08cb1 d195a5');
  box(128,125,337,75,river[1]);
  for(let i=0;i<610;i++) {
    const x=rand(168,422), y=rand(124,200);
    box(x,y,rand(1,10),1,pick(Math.abs(x-328)<(y-88)*.38 ? river.slice(2):river.slice(0,3)));
  }
  ridge([[0,106],[196,103],[225,109],[260,113],[302,131],[361,152],[420,139],[W,83]],rock[7],1);
  poly([[219,134],[312,135],[344,154],[327,170],[401,184],[242,200]],river[1]);
  for(let i=0;i<155;i++)box(rand(282,329),rand(141,170),rand(2,12),1,pick(river.slice(2)));
}

function railway() {
  const [dark,red,brown,brick,sand,light]=pal('392e47 674151 8e4e4a b36553 e09157 ffd18a',
    '181935 292546 3d3356 5d4770 866084 c38183');
  // Preserve the valley visible in the five arches.
  for(let x=247;x<W;x++) {
    const d=((x-247)%49)-24;
    const span = r => Math.abs(d)>r ? 90 : Math.round(22-23*Math.sqrt(1-(d/r)**2));
    const top=131;
    box(x,127,1,span(19)+5, dark);
    box(x,124,1,span(20)+7, brown);
    box(x,123,1,span(21)+6,brick);
    if(Math.abs(d)>20) box(x,128,1,65,d<0?red:brick);
    if(Math.abs(d)===23) box(x,129,1,55,d<0?brown:sand);
    if(Math.abs(d)<23) box(x,top-4+span(22),1,2,sand);
  }
  for(let x=247;x<W;x+=49) {
    box(x-4,124,8,24,brown);box(x-3,124,4,24,brick);
    box(x-4,124,1,24,light);
    box(x-6,144,12,5,red);box(x-6,144,10,2,sand);
    for(let i=0;i<20;i++)box(x+rand(-3,0),rand(128,183),rand(1,4),1,pick([sand,brown]));
  }
  box(246,119,290,7,dark);box(246,122,290,2,red);box(246,124,290,1,sand);
  for(let x=246;x<W;x+=8) {box(x,120,5,2,brown);box(x,120,4,1,light);}
  const [ink,wheel,shade,paint,lit,cream,glass,shine]=pal(
    '392838 574350 a92b2b df3930 ff6a38 fff3bc 344052 8b8990',
    '151831 272341 72223d ad2e40 db4c3e f8ac71 ffc657 fff2a8');
  for(const x of [354,415,476]){
    box(x+3,98,54,2,ink);box(x+2,99,56,2,wheel);box(x+5,98,49,1,cream);
    for(let i=0;i<3;i++) {
      box(x+8+i*15,96,9,2,ink);box(x+8+i*15,96,8,1,shine);
    }
    box(x+1,100,58,15,ink);box(x+2,100,56,14,shade);
    box(x+3,101,55,11,paint);box(x+3,100,54,1,lit);
    box(x+2,103,56,8,cream);box(x+1,112,57,1,lit);
    for(let i=0;i<6;i++) {
      const w=x+14+i*7;
      box(w,104,6,5,glass);
      box(w,104,4,1,shine);box(w+1,105,2,3,shine);
      if(i%2===1)box(w+3,107,2,2,wheel);
    }
    for(const u of [6,45]){
      box(x+u,115,8,3,ink);box(x+u-1,118,4,1,ink);box(x+u+6,118,3,1,ink);
    }
    box(x+20,115,19,2,wheel);box(x+58,108,4,5,ink);
    box(x+6,102,6,12,shade);box(x+7,103,4,10,paint);box(x+7,104,4,5,glass);box(x+7,104,2,3,shine);
  }
  // Sloped cab, headlamp, pantograph and overhead lines.
  poly([[356,100],[355,114],[345,114],[346,106],[350,100]],ink);
  poly([[357,100],[357,113],[346,113],[348,105],[351,100]],paint);
  line(350,102,-3,7,cream,2);line(352,103,-2,5,glass,2);
  box(350,109,10,2,cream);box(346,112,5,1,cream);box(347,114,9,2,ink);
  box(345,110,4,2,0xffc94b);box(345,110,3,1,0xfffcd9);
  for(const x of [384,471]) {
    line(x,97,-8,-4,ink);line(x-8,93,7,-4,ink);box(x-4,89,8,1,ink);
  }
  for(const x of [305,407,509]){
    for(let u=0;u<102;u++){
      box(u+x,84+Math.round(5*Math.sin(u*Math.PI/102)),1,1,red);
      box(u+x,89,1,1,red);
    }
    box(x,82,2,39,dark);box(x,83,1,36,sand);box(x-5,84,12,1,dark);
    line(x,90,6,-5,dark);box(x-2,116,6,4,dark);
  }
  // The rail catches the sun.
  box(254,119,275,1,light);
}

function pines() {
  const fir=pal('232b37 283944 3a4544 4c5547 7c6a44 b9703b ef893a f6b744 ffe16a',
                '0e1931 10213d 192e4c 25415d 3b5774 67415d 9d555a c17759 f0b259');
  function tree(x,y,h,autumn) {
    const bark=fir[autumn?2:0];
    box(x-1,y-h,2,h,bark);
    for(let k=2;k<h-4;k++) {
      const w=Math.max(1,Math.floor(k*.22*(.62+.48*Math.cos(k*32/h)))+rand(0,2));
      const v=y-h+k;
      box(x-w,v,w*2+1,1,autumn?fir[5]:bark);
      box(x-w-1,v,rand(1,w+1),1,autumn?fir[rand(6,8)]:fir[rand(1,4)]);
      box(x+w,v+1,2,1,bark);
      if(k%3===0)box(x+1,v,Math.ceil(w*.6),1,bark);
    }
    box(x,y-h-3,1,5,fir[3]);
  }
  ridge([[0,123],[155,112],[223,127],[268,169],[303,184],[380,206],[386,200],[437,175],[476,150],[W,110]],fir[0],2);
  for(let i=0;i<124;i++){
    const x=rand(0,320);
    tree(x,Math.round(102+Math.max(x-152,0)*.64+11*Math.sin(x/31))+rand(0,14),rand(14,54),i%4===0);
  }
  for(let i=0;i<44;i++){
    const x=rand(364,552);
    tree(x,Math.round(218-(x-364)*.55)+rand(-7,6),rand(16,39),i%4===0);
  }
  tree(523,158,91,false);tree(539,149,113,false);tree(509,165,60,true);
  tree(284,197,44,false);tree(357,206,48,false);tree(386,200,47,true);
  // Fill the nearer slope, also visible on wide screens without the clock mask.
  for(let row=0;row<3;row++) {
    for(let x=-8;x<238;x+=rand(6,14)) {
      const y=138+row*21+Math.round(Math.max(x-147,0)*.46+9*Math.sin(x/36))+rand(-6,7);
      tree(x,y,rand(25,52),rand(1,10)===1);
    }
  }
  // Low, sunlit wild grass, with a platform at the overlook.
  const flowers=pal('6c412f 9b4729 b95429 e68527 f59332 ffbf51 fbe671 fff8bc',
                    '2b2540 482c48 6b3b55 934b4e ad6252 d78244 f8ac53 fedb86');
  for(let i=0;i<1940;i++){
    const x=rand(0,547), y=Math.round(209-Math.abs(x-260)*.14+Math.sin(x/8)*3)+rand(-5,19);
    const dx=rand(-5,5),dy=rand(4,15);
    line(x,y,dx,-dy,flowers[rand(0,4)],rand(1,2));
    box(x+dx,y-dy,rand(1,4),rand(1,2),flowers[rand(3,7)]);
  }
  const [ink,wood,sun,edge]=pal('372c3a 815144 c07841 fbb458','0d1a31 32304b 594355 8d6363');
  for(const x of [400,477]) {
    box(x,177,6,24,ink);box(x,177,2,19,sun);
    box(x,155,4,24,ink);
  }
  for(const y of [157,164,175]){
    box(394,y,94,7,ink);box(395,y,91,5,wood);box(395,y,90,1,edge);
    box(396,y+1,64,1,sun);box(401,y+2,2,2,ink);box(478,y+2,2,2,ink);
  }
  box(390,175,101,2,edge);
  // Travel bag, brass buckle and folded map.
  box(461,156,10,9,ink);box(463,158,6,3,wood);
  box(456,160,21,15,ink);box(457,161,18,13,sun);
  box(457,162,16,12,wood);box(457,161,15,1,edge);
  for(const x of [460,469]){box(x,161,2,13,ink);box(x,166,2,3,edge);}
  box(473,157,5,4,ink);box(473,157,4,3,color('fff4ce','a4b6c9'));
  // Scarf and striped tail on the little passenger.
  const [outline,dark,fur,lit,chin,red,redHi]=pal('4a2830 b74e2f ed7733 ffb84e fff5cc b5272e ff4e32',
    '281e32 914333 d5733e fca44d f5c68c 8c2134 e54d32');
  const x=430,y=148;
  line(x-3,y+22,-13,2,outline,5);line(x-16,y+24,-3,11,outline,5);
  line(x-19,y+35,6,2,outline,5);
  line(x-3,y+23,-12,2,fur,3);line(x-15,y+25,-3,11,fur,3);line(x-18,y+36,6,2,chin,3);
  box(x-14,y+24,3,4,dark);box(x-17,y+30,4,2,dark);
  oval(x,y+14,12,13,outline);oval(x,y+14,11,12,dark);oval(x-2,y+13,9,11,fur);
  oval(x-6,y+13,4,9,lit);box(x-10,y+20,5,5,chin);
  for(const k of [10,15,20])line(x+3,y+k,6,1,dark,2);
  poly([[x-12,y],[x-12,y-15],[x-4,y-10],[x+4,y-10],[x+11,y-15],[x+11,y]],outline);
  poly([[x-11,y],[x-11,y-13],[x-3,y-8],[x+3,y-8],[x+10,y-13],[x+10,y]],fur);
  oval(x-1,y-1,13,9,outline);oval(x-1,y-2,12,8,fur);
  oval(x-5,y-2,8,7,lit);oval(x-11,y+1,3,3,chin);
  box(x-14,y-1,2,1,outline);box(x-11,y-4,1,2,outline);
  for(const k of [-5,0,5])line(x+k,y-9,0,k===0?4:2,dark,2);
  box(x-10,y+5,21,4,red);box(x-10,y+5,16,2,redHi);
  line(x+6,y+5,17,5,red,4);line(x+6,y+5,18,4,redHi,2);box(x+21,y+9,2,4,chin);
}

export function valley(night) {
  begin(night,386);
  sunset(night);
  alps();
  railway();
  pines();
  save(night?'valley-night':'valley');
}
