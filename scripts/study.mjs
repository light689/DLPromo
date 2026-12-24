// 雪窗书房 · a winter afternoon seen through the window above the desk.
import { W, begin, save, rand, pick, color, pal, box, oval, line, poly, ridge } from './pixels.mjs';

function winter(night) {
  const sky=pal('68a5c6 7ab8d1 88c8df a4d6e6 c6e2e8 f3f0de fbf1cd',
                '101735 192145 1e2c54 27355c 37426b 554f79 8b7597');
  for(const [i,c] of sky.entries()){
    box(0,i*14,W,16,c);
    if(i)for(let k=0;k<55;k++)box(rand(0,W),i*14-rand(1,3),rand(4,26),1,c);
  }
  const far=pal('e5f3f0 fff8e5 aad1dd 82b3cb 6799b4 52829d',
                '485482 526491 3e4e78 354265 273757 192e50');
  if(night) {
    oval(388,39,15,15,0x565978);
    oval(388,39,13,13,0x9393ac);
    oval(388,39,12,12,0xffefc4);
    oval(384,35,3,2,0xf3dda8);oval(392,42,2,2,0xf3dda8);
  }
  for(const [x,y] of [[319,38],[353,58],[456,29],[397,86],[147,60]]) {
    for(let i=0;i<12;i++){
      const u=rand(-23,22);
      const h=rand(3,13)-Math.floor(Math.abs(u)/4);
      if(h>0) oval(x+u,y-h,rand(6,17),h,far[0]);
    }
    for(let i=0;i<31;i++)box(x+rand(-36,33),y-rand(-3,6),rand(4,20),1,pick(far.slice(0,3)));
  }
  ridge([[0,50],[158,43],[190,60],[233,53],[280,86],[303,63],[351,86],[411,65],[461,83],[W,56]],far[2],1);
  ridge([[0,75],[123,68],[207,93],[267,61],[331,97],[364,84],[388,91],[414,73],[455,84],[W,70]],far[3],2);
  for(let x=0;x<W;x+=4) {
    const y=Math.round(96+9*Math.sin(x/27)) +rand(-2,2);
    const h=rand(4,13);
    poly([[x-3,y],[x,y-h],[x+4,y]],far[4]);
    box(x-3,y,7,45,far[4]);
  }
  const [ink,shade,wall,lit,snow,ice,glass,glow]=pal('406783 688fa7 e3b896 ffe6af fffef5 c6e4ef 497791 ffe492',
      '152241 28375c 694955 ae6a58 9fb8d6 5a78a4 ffa057 ffe395');
  function house(x,y,w,h) {
    const a=Math.floor(w*.32), top=y-h, roof=top-Math.floor(a*.9);
    box(x,top,w,h,shade);box(x,top,a*2,h,wall);
    poly([[x,top],[x+a,roof],[x+2*a,top]],lit);
    poly([[x+a,roof],[x+w-a,roof],[x+w+3,top+1],[x+2*a,top+1]],ink);
    poly([[x+a,roof-1],[x+w-a,roof-1],[x+w+2,top-2],[x+2*a,top-2]],ice);
    line(x+a,roof-2,x+w-a-(x+a),0,snow,2);
    line(x-2,top,a+2,roof-top-2,snow,2);
    line(x+a,roof-2,a+2,top-roof+1,snow,2);
    box(x+w-a+1,roof-4,4,7,ink);box(x+w-a,roof-5,6,2,snow);
    box(x+a-1,top-3,3,3,glass);box(x+a,top-3,1,2,glow);
    for(let u=2;u<w-2;u+=7) {
      box(x+u,top+3,4,6,ink);box(x+u,top+4,3,4,glass);
      if(u%2===0)box(x+u,top+4,1,3,glow);box(x+u-1,top+9,6,1,ice);
    }
  }
  for(const x of [114,153,182,261,295,329,377,418,457])house(x,122,rand(33,44),rand(11,19));
  box(0,121,W,26,ice);
  function pine(x,y,h) {
    box(x-1,y-h,3,h,ink);
    for(let i=0;i<5;i++){
      const mid=Math.round(y-h+h*i*.145), w=Math.round(h*(.085+i*.033)), bottom=mid+w+6;
      poly([[x-w-3,bottom],[x,mid],[x+w+3,bottom]],ink);
      poly([[x-w-2,bottom-3],[x,mid-2],[x+w+1,bottom-3]],ice);
      poly([[x-w-2,bottom-4],[x-1,mid-2],[x+4,bottom-8]],snow);
      for(let k=0;k<14;k++) {
        const u=rand(-w,w);
        box(x+u,bottom-rand(2,7),rand(2,4),rand(1,3),u<0?snow:ice);
      }
    }
  }
  for(const [x,h] of [[68,86],[128,58],[206,72],[264,104],[308,61],[321,39],[395,52],[422,72],[485,100]]) pine(x,133,h);
  // Scattered flakes, then a much closer layer catching the light.
  for(let i=0;i<424;i++){
    const x=rand(12,493), y=rand(5,126);
    box(x,y,1,1,pick([snow,ice,0xe9f5ff]));
    if(i%11===0){box(x,y,2,2,0xf6fff9);box(x-1,y,4,1,snow);}
  }
}

function windowFrame(){
  const [black,ink,wood,amber,edge,light]=pal('3d2d33 714335 a65c3c dc824a f7b36a ffe2a2',
    '18182d 302038 5c3340 924844 c67450 f4a861');
  for(const x of [0,245,339,486]) {
    const w=x===339?10:18;
    box(x,0,w,139,black);box(x+1,0,w-4,138,wood);
    box(x+1,0,2,130,edge);box(x+w-4,0,2,129,ink);
    box(x+w-1,0,1,130,amber);box(x+4,0,1,134,amber);
  }
  box(0,0,W,10,black);box(0,0,W,7,wood);box(0,6,W,1,amber);
  box(0,129,W,13,ink);box(0,129,W,3,light);box(0,132,W,3,amber);box(0,137,W,2,black);
  box(496,0,48,131,black);box(499,0,44,131,ink);
  for(const x of [506,518,533])box(x,0,2,130,wood);
  // Books and a tin on the short return of a shelf.
  box(492,73,54,7,black);box(492,73,52,4,amber);box(492,73,52,1,edge);
  const bindings=pal('bd4e38 e97941 cd8833 287371 59938c f6cf84','853b39 99473d b46537 194850 326265 e79954');
  let x=495;
  for(const w of [6,9,7,6,10,11]){
    const h=rand(19,43);
    box(x,73-h,w-1,h,pick(bindings));
    box(x,74-h,1,h-3,edge);
    for(const d of [5,9,h-5])box(x+1,73-d,w-3,1,edge);
    x+=w;
  }
  box(501,91,30,39,black);box(502,91,27,37,amber);
  box(502,97,25,29,wood);box(502,99,23,1,light);
  box(504,103,19,17,edge);box(506,105,15,13,ink);
  poly([[508,115],[514,107],[519,115]],edge);
  // Hanging pothos above the lamp and on the far side.
  const leaves=pal('25403a 375b42 608348 8fb143 c0cf50 eff18a','101e2b 1e3841 345350 58704c 8e963f bcac4f');
  for(const [root,h] of [[264,51],[279,31],[301,15],[490,66],[476,37],[464,23],[443,15],[524,27],[540,30]]) {
    for(let y=0;y<h;y++){
      const u=Math.round(root+4*Math.sin(y/8));
      box(u,y,2,2,leaves[1]);
      if(y%6)continue;
      const dx=y%12===0?-5:5;
      line(u,y,dx,1,leaves[0]);
      oval(u+dx,y+3,4,3,leaves[0]);
      const tone=rand(1,3);
      oval(u+dx-1,y+2,3,3,leaves[tone]);box(u+dx-2,y,2,4,leaves[tone+2]);
      box(u+dx-1,y+5,2,3,leaves[1]);
    }
  }
  // Cable carrying a string of warm bulbs.
  for(let x=0;x<495;x++){
    const y=8+Math.round(12*Math.abs(Math.sin((x-245)*Math.PI/130)));
    box(x,y,1,1,ink);
    if((x-268)%29===0){
      box(x-1,y,2,5,black);oval(x,y+6,3,4,0xe69241);
      oval(x,y+6,2,3,0xffda63);box(x-1,y+4,2,4,0xfff7c7);
    }
  }
}

function desk() {
  const [ink,shade,wood,sun,lit,rim]=pal('492f31 844234 b45d31 dc8240 f2a254 ffc876',
      '241931 542738 853c38 b05a3c d17642 f3964a');
  box(0,139,W,61,wood);
  for (let i=0;i<520;i++) box(rand(0,W),rand(140,200),rand(2,49),rand(1,2),pick([sun,sun,wood,shade]));
  for(const y of [142,156,177,198]){
    box(0,y,W,1,shade);box(0,y+1,W,1,lit);
  }
  poly([[229,140],[326,140],[300,200],[126,200]],sun);
  // Pool of light, books and pencils.
  oval(405,166,106,22,sun);oval(414,163,74,17,lit);
  for(let i=0;i<80;i++)box(rand(315,482),rand(155,185),rand(3,12),1,pick([sun,rim]));
  const paper=pal('bf8952 eab373 f7d68d ffeeb9 fffcdc','9d5540 d78057 f29d57 ffd57a fff7be');
  const green=pal('203c37 255853 3e8270 7caa74 d3da90','182738 1c3943 315c56 5a7c52 abb471');
  const book=(x,y,w,h,c,spine=13)=>{
    box(x,y,w,h,ink);
    box(x+1,y+1,w-2,h-2,c);box(x+2,y+1,w-4,1,lit);
    box(x+spine,y+3,w-spine-1,h-6,paper[1]);box(x+spine+1,y+4,w-spine-2,h-8,paper[3]);
    box(x+spine+2,y+6,w-spine-5,1,paper[2]);
    box(x+4,y+3,1,h-6,paper[2]);box(x+6,y+3,1,h-6,paper[2]);
  };
  for(const x of [125,245]) {
    oval(x+21,172,45,5,shade);
    book(x-12,159,72,14,green[1]);book(x-6,148,72,12,0x963e2a);
    book(x-4,136,57,13,0xd4872d);book(x+3,127,54,10,green[2]);
  }
  // A tomato next to the window.
  const [red,paint,shine]=pal('a32a20 dc4c27 f87d39','812539 bd3927 f15b30');
  oval(273,114,16,13,ink);oval(273,114,15,12,red);oval(271,112,13,10,paint);
  oval(268,112,10,9,shine);box(262,107,5,2,paper[4]);box(261,109,2,3,paper[4]);
  for(const [dx,dy] of [[-8,-2],[5,-6],[8,1],[-1,-6],[-5,3]])line(272,102,dx,dy,green[1],2);
  oval(272,102,5,2,green[2]);
  // Articulated desk lamp.
  oval(472,155,26,5,shade);oval(471,153,23,5,ink);oval(470,150,22,5,green[1]);
  oval(469,149,19,3,green[3]);box(462,142,13,9,green[0]);box(464,142,3,8,green[2]);
  for(const [x,y,u,v] of [[466,146,22,-48],[486,97,-46,-43]]) {
    line(x,y,u,v,ink,6);line(x,y,u,v,green[1],4);line(x,y,u,v,green[3]);
    line(x-5,y,u,v,ink,2);line(x-5,y,u,v,lit);
    oval(x+u+2,y+v+2,7,7,ink);oval(x+u+1,y+v+1,6,6,green[1]);
    oval(x+u,y+v+1,3,3,sun);box(x+u-1,y+v,2,2,rim);
  }
  line(440,55,-11,15,ink,7);line(440,54,-11,15,green[2],5);
  // Bell shade and brass rolled lip.
  poly([[421,60],[437,68],[445,98],[443,105],[390,83],[393,79]],ink);
  poly([[422,61],[436,68],[443,101],[393,82]],green[1]);
  poly([[422,61],[427,64],[422,88],[396,81]],green[2]);
  poly([[420,64],[422,65],[413,81],[399,80]],green[3]);
  line(404,77,12,-9,green[4],2);
  line(391,80,51,21,ink,5);line(392,80,50,21,rim,2);
  line(392,84,48,20,0xffcc4b,2);
  oval(414,94,7,6,0xffd54d);oval(414,95,5,4,0xfff4ab);box(411,93,5,3,0xfffcdf);
  // A warm mug, with cocoa and a trail of steam.
  oval(322,164,21,4,shade);
  oval(310,151,9,9,paper[3]);oval(310,151,6,6,sun);
  box(312,139,24,21,ink);oval(324,159,12,5,ink);
  box(313,139,22,20,paper[1]);oval(324,158,11,5,paper[1]);
  box(318,142,17,17,paper[3]);oval(326,157,8,4,paper[3]);box(331,143,3,14,paper[4]);
  oval(324,139,12,4,paper[4]);oval(324,139,10,3,paper[1]);oval(324,140,9,2,shade);
  box(322,148,6,3,paint);box(325,147,4,4,paint);box(323,151,4,2,paint);box(324,153,2,1,paint);
  for(const [x,y] of [[320,130],[327,128]]) {
    for(let n=0;n<18;n++)box(x+Math.round(2*Math.sin(n/3)),y-n,n>12?1:2,1,0xfff8e2);
  }
  // An open notebook, ribbon and pencil.
  poly([[267,183],[337,171],[388,179],[371,203],[234,205]],shade);
  poly([[268,178],[332,169],[386,176],[366,201],[245,201]],green[0]);
  poly([[270,177],[306,170],[326,172],[339,170],[384,176],[364,199],[252,200]],paper[1]);
  poly([[270,177],[304,170],[325,173],[307,200],[250,200]],paper[3]);
  poly([[325,173],[347,171],[384,176],[365,198],[309,200]],paper[4]);
  for(let i=0;i<7;i++){
    line(275-i*2,179+i*3,32-i%3*4,-3,paper[0]);
    line(338-i*2,175+i*3,32-i%3*5,3,paper[1]);
  }
  line(325,174,-17,25,paint,2);line(362,178,-31,19,ink,4);line(362,178,-31,19,0xf29a29,3);
  line(337,194,-8,5,ink,2);line(337,194,-5,3,paper[2],2);
  box(360,177,5,4,paint);
  // Sleeping tabby inside the light pool, head tucked over paws.
  const [outline,fur,stripe,gold,honey,white]=pal('632e29 ca5b28 a74020 f48935 ffb54b fff3bf',
    '512536 b34725 8c3627 ea7429 ffa83a ffe5a0');
  const x=411,y=151;
  oval(x+4,y+22,55,8,shade);
  oval(x+6,y-1,40,24,outline);oval(x+6,y-2,39,22,fur);
  oval(x+5,y-6,36,18,gold);oval(x+3,y-13,31,11,honey);
  for(const [i,h] of [[-9,9],[5,14],[18,11],[29,7]]){
    const v=y-23+Math.round(i*i/86);
    poly([[x+i-3,v],[x+i+2,v],[x+i+8,v+h],[x+i+4,v+h-1]],fur);
  }
  for(const u of [-35,-24]){
    oval(x+u,y+17,11,6,outline);oval(x+u,y+16,10,5,white);
    box(x+u-6,y+17,1,4,paper[1]);box(x+u-2,y+17,1,4,paper[1]);
  }
  const cx=x-25;
  poly([[cx-22,y-5],[cx-21,y-23],[cx-5,y-12],[cx+6,y-14],[cx+19,y-24],[cx+21,y-1]],outline);
  poly([[cx-20,y-6],[cx-19,y-19],[cx-6,y-10],[cx+7,y-11],[cx+18,y-21],[cx+19,y-1]],honey);
  poly([[cx-17,y-8],[cx-17,y-16],[cx-9,y-10]],paint);
  poly([[cx+10,y-11],[cx+17,y-18],[cx+16,y-7]],paint);
  oval(cx,y,22,16,outline);oval(cx,y-1,21,15,gold);oval(cx-4,y-3,17,13,honey);
  oval(cx-4,y+6,17,8,white);oval(cx-5,y+1,5,5,white);
  for(const u of [-12,-5,2])line(cx+u,y-14,1,u===-5?7:4,fur,3);
  for(const u of [-15,2]) {
    line(cx+u,y-1,2,2,outline,2);line(cx+u+2,y+1,3,0,outline,2);box(cx+u+5,y-1,2,2,outline);
  }
  box(cx-6,y+4,4,2,stripe);box(cx-5,y+6,2,2,outline);
  box(cx-8,y+8,4,1,outline);box(cx-4,y+8,4,1,outline);
  for(const v of [-2,3,8])line(cx+14,y+v,7,-3,stripe,2);
  line(cx-15,y+5,-13,-2,paper[3]);line(cx-15,y+7,-13,3,paper[3]);
  for(const [c,r] of [[outline,8],[gold,6]]) {
    for(let i=0;i<49;i++){
      const u=x+42-i, v=y+7+Math.round(11*Math.sin(i/22));
      oval(u,v,r,r,i<40?c:c===gold?white:outline);
    }
  }
  for(const [u,v] of [[26,15],[16,18],[34,12]])line(x+u,y+v-5,-2,10,fur,3);
  book(479,175,81,16,green[0],18);book(484,162,62,14,red,15);
  book(491,144,61,19,green[2],13);box(511,150,7,20,paint);box(511,151,1,18,shine);
  oval(510,135,17,7,ink);box(493,116,34,20,paint);oval(510,135,17,6,paint);
  box(494,117,17,19,shine);box(495,122,5,10,lit);box(491,115,38,6,ink);
  box(492,115,36,4,shine);box(492,115,35,1,rim);
  for(let i=0;i<11;i++) {
    const u=rand(-19,19),h=rand(12,41);
    line(508,114,u,-h,green[0],2);
    oval(509+u,115-h,5,8,green[rand(0,2)]);oval(506+u,112-h,3,5,green[3]);
    box(505+u,109-h,2,3,green[4]);
  }
}

export function study(night) {
  begin(night,725);
  winter(night);
  windowFrame();
  desk();
  save(night?'study-night':'study');
}
