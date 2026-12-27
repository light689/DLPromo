// 云海星台 · above a sea of clouds, a cat shares the observatory's view.
import { W, H, begin, save, rand, pick, color, pal, box, oval, line, poly, ridge } from './pixels.mjs';

function sky(night) {
  const tones = pal('509ede 62b3e7 79c4e8 8ad2ef a3e2f5 bdebfa d9f7f7 fffad6 fff2c1 f7d79e',
                    '171939 1a2054 202c66 2c4282 4256a0 5969b2 7479ba 9a80c2 c789bc ebb8bb');
  for (const [i,c] of tones.entries()) {
    const y=i*11;
    box(0,y,W,H,c);
    if (i) for(let k=0;k<43;k++) box(rand(-16,W),y-rand(1,3),rand(3,34),1,c);
  }
  if (night) {
    // A dusty band of stars, with clusters either side of the brighter core.
    const dust=pal('', '38448d 494c97 5058a8 6266b9 8980c2 c298cf ffdfc7');
    for(let j=0;j<2200;j++) {
      const x=rand(90,510),z=rand(-28,28)+rand(-17,17);
      const y=Math.round(73-(x-206)*.33+z+8*Math.cos(x/22));
      if(y<0 || y>93) continue;
      const i=Math.max(0,Math.min(6,rand(-1,4)+Math.floor(y/23)-Math.floor(Math.abs(z)/9)));
      box(x,y,rand(1,Math.abs(z)<13?6:2),1,dust[i]);
    }
    for(let i=0;i<445;i++){
      const x=rand(0,W-1),y=rand(1,84);
      box(x,y,1,1,pick([0xc1c1fc,0xb6ecff,0x7781be,0xffdfc7]));
      if(i%33===0) {
        box(x-1,y,3,1,0xd5bbf9);box(x,y-1,1,3,0xb3eafb);box(x,y,1,1,0xfff4db);
      }
    }
    // Rings pass behind the disc and then across its lit side.
    const ring=()=>{ for(let x=-42;x<=42;x++){
      const v=Math.sqrt(1-x*x/(42*42))*6-x*.35;
      box(309+x,39+v,1,2,0xffc097);
      box(309+x,39+v,1,1,0xfffdd0);
      if(Math.abs(x)>16)box(309+x,43+v,1,1,0xd0bae9);
    }};
    for(let x=-42;x<=42;x++) {
      const v=-Math.sqrt(1-x*x/(42*42))*6-x*.35;
      box(309+x,39+v,1,2,0xe6a3bd);
    }
    oval(309,39,21,21,0x8578cb);
    oval(309,39,20,20,0xffdea5);
    oval(306,40,18,18,0xffbc8b);
    oval(303,42,14,15,0xe98597);
    oval(301,44,11,12,0xaf5a93);
    line(296,28,16,-5,0xffe3ae);
    line(303,31,19,-6,0xffe0ab,2);
    line(291,40,30,-10,0xf7a69b);
    line(309,54,13,-5,0xf9938c,2);
    ring();
    for(const [x,y,len] of [[380,16,33],[227,46,12],[532,37,28]]) {
      line(x,y,-len,Math.round(len*.38),0x9480ce);
      line(x-Math.round(len*.45),y+Math.round(len*.17),-Math.round(len*.55),Math.round(len*.21),0xfacfc6);
      box(x-len,y+Math.round(len*.38),2,2,0xfffbea);
    }
  } else {
    const balloon=(x,y,s,red,shadow)=>{
      const w=2*s,h=2*s+2;
      const cream=0xfff6cd;
      line(x-w+2,y+5,w-2,3*s,0x995967);
      line(x+w-2,y+5,-w+2,3*s,0x995967);
      box(x-2,y+3*s+3,5,4,0x664454);box(x-2,y+3*s+3,4,2,0xf8a453);
      poly([[x-w,y],[x+w,y],[x+3,y+3*s],[x-3,y+3*s]],shadow);
      oval(x,y,w,h,shadow);oval(x-2,y-1,w-2,h-1,red);
      oval(x-2,y-2,s+2,h-2,cream);oval(x-1,y-1,s-2,h-1,red);
      for(let i=0;i<3;i++)box(x-s+i,y-s+2-i*3,2,3,0xffffff);
      line(x-w+2,y+s,w-2,s-2,cream);line(x+w-2,y+s,-w+2,s-2,cream);
      box(x-3,y+3*s-2,7,2,0xf9cc81);
    };
    balloon(312,34,9,0xf65b40,0xbe4247);
    balloon(261,53,5,0xffb046,0xd85d3d);
    for(const [x,y] of [[353,32],[365,26],[57,43],[85,31],[267,20],[371,44]]){
      line(x,y,-4,-3,0x45638c);line(x,y,4,-3,0x45638c);
    }
  }
}

function clouds(x,y,len,n) {
  const c=pal('81a7db 9abce4 b9d7ee d4e7f1 e8f3f6 fff8e5 fffef6',
              '354582 455095 5b5dac 7770b7 9078bf b787c3 e9acc7');
  for(let i=0;i<n;i++) {
    const a=x+rand(0,len), h=rand(5,17), w=h+rand(2,15);
    const b=y-rand(0,10);
    oval(a,b,w,h,c[6]);oval(a-3,b+3,w-1,h-1,c[5]);
    oval(a-7,b+6,w-3,h,c[3]);oval(a-9,b+9,w-5,h-2,c[2]);
    for(let k=0;k<12;k++) {
      const dx=rand(-w+6,w-5),dy=Math.round(h*Math.sqrt(1-dx*dx/(w*w)));
      oval(a+dx,b-dy+rand(3,8),rand(3,8),rand(2,6),c[rand(4,6)]);
    }
  }
  for(let i=0;i<3*n;i++) box(x+rand(-40,len),y+rand(-5,8),rand(1,22),1,pick(c.slice(1)));
}
function horizon() {
  clouds(-30,72,184,14);
  clouds(192,91,154,14);
  clouds(492,59,106,14);
  const hills=pal('8ba6d6 678dc1 4b73a7 455c91','5c598a 444678 343872 232a55');
  ridge([[0,83],[49,66],[85,76],[174,94],[223,84],[249,91],[285,97],[347,59],[352,64],[361,65],[384,85],[416,70],[453,87],[W,62]],hills[0],1);
  ridge([[0,86],[52,89],[142,57],[171,70],[198,71],[229,85],[261,95],[322,100],[390,77],[460,94],[W,69]],hills[1],1);
  ridge([[0,117],[127,78],[149,105],[194,91],[247,107],[294,109],[324,103],[388,84],[439,100],[W,81]],hills[2],2);
  clouds(-20,123,W+55,58);
  clouds(-19,142,W,49);
  clouds(-20,167,W,42);
  clouds(7,192,W,41);
}

function observatory() {
  const [ink,deep,wall,shade,cream,white,lit,glass]=pal(
    '293958 3e5475 7c96af b4cbcf fcebc5 fff9e3 ffac43 5bbed8',
    '131932 212957 394377 505b90 877c94 f0bb9f fda047 ffe9a8');
  const [edge,teal,mid,light,top]=pal('264964 216678 318890 54b9ac 92debd',
                                       '22234d 2b3163 364677 5968a7 7889c0');
  const fir=pal('223750 22476a 236573 3e8d7a 75ab6a','10152e 19224a 282f5d 384577 425988');
  function pine(x,y,h) {
    box(x,y-h,1,h,ink);
    for(let k=1;k<h;k++) {
      const w=Math.floor(k*.24)+rand(0,2);
      box(x-w,y-h+k,2*w+1,1,fir[rand(0,1)]);
      box(x+w-rand(1,w+1),y-h+k,rand(1,w+1),1,fir[rand(2,4)]);
    }
  }
  for(let i=0;i<18;i++) pine(rand(490,W),106,rand(28,66));
  for(let i=0;i<21;i++) pine(rand(359,434),124,rand(13,39));
  // Copper dome with a rotating slit pointing into the open sky.
  const cx=458,cy=78;
  oval(cx,cy,41,39,ink);oval(cx,cy,40,38,edge);
  oval(cx+3,cy-1,37,37,teal);oval(cx+7,cy-2,32,36,mid);
  oval(cx+12,cy-5,25,31,light);oval(cx+16,cy-10,19,24,top);
  for(const offset of [-31,-21,-10,0,12,25,34]) {
    for(let dy=0;dy<38;dy++) {
      const x=cx+Math.round(offset*Math.sqrt(1-dy*dy/(38*38)));
      box(x,cy-dy,1,1,teal);box(x+1,cy-dy,1,1,top);
    }
  }
  poly([[413,78],[419,58],[430,44],[444,39],[463,39],[449,48],[442,60],[440,78]],ink);
  poly([[421,78],[424,58],[432,46],[446,41],[454,41],[442,49],[437,60],[434,78]],deep);
  line(442,62,3,-11,cream,2);line(445,51,11,-10,white,2);line(455,41,7,-3,cream,2);
  box(439,61,3,15,wall);box(441,61,1,15,cream);
  // The big telescope and its metal hoops.
  const tube=[[438,55],[431,68],[385,40],[394,25]];
  poly(tube,ink);
  poly([[435,56],[431,65],[388,39],[395,27]],wall);
  line(395,27,39,28,white,3);line(393,30,40,27,cream,3);
  for(const [x,y] of [[394,24],[402,29],[421,42]]) {
    line(x,y,-9,15,ink,3);line(x+2,y+2,-9,13,lit,2);
  }
  line(392,23,-10,16,ink,4);line(392,25,-8,13,teal,2);
  box(445,37,22,4,ink);box(446,37,20,2,top);
  // Drum, windows and balcony.
  box(419,76,79,39,ink);box(420,77,77,37,wall);
  box(442,78,53,37,shade);box(466,78,23,37,cream);
  for(let x=424;x<494;x+=10) {
    box(x,86,6,11,deep);box(x+1,87,4,9,glass);
    box(x+1,91,4,1,deep);box(x+1,87,4,2,lit);box(x-1,97,8,2,cream);
  }
  for (const y of [75,103]){
    box(413,y,90,5,ink);box(414,y,86,2,shade);box(450,y,51,1,white);
    box(419,y+5,79,2,deep);
  }
  box(412,98,92,1,ink);
  for(let x=413;x<=503;x+=6) box(x,98,1,6,ink);
  box(394,99,32,21,ink);box(396,102,29,17,shade);
  box(405,105,7,13,deep);box(417,105,5,6,glass);
  poly([[388,103],[402,90],[425,90],[435,103]],ink);
  poly([[390,102],[402,91],[424,91],[433,102]],teal);line(402,91,22,0,top);
  box(397,71,1,26,ink);box(396,71,3,2,lit);
  poly([[396,74],[384,77],[396,80]],0xe7543a);
  ridge([[323,162],[356,130],[397,114],[440,108],[496,108],[W,88]],fir[0],1);
  for(let i=0;i<73;i++) {
    const x=rand(344,W);
    pine(x,Math.round(153-(x-368)*.22)+rand(-6,6),rand(13,32));
  }
  for(let i=0;i<56;i++){
    const x=rand(330,W);
    oval(x,Math.round(164-(x-378)*.22)+rand(-4,9),rand(3,12),rand(4,14),pick(fir));
  }
}

function overlook() {
  const [ink,bark,wood,rim,glow,light]=pal('302840 5e4041 9d604c cd8853 ffb451 fffabf',
                                            '0e1333 272346 523756 865064 f69054 ffe2a1');
  const grass=pal('193748 254d53 316451 47784c 78aa41 a8c848 e0eb80',
                  '10142f 142040 1f2c52 273a65 445784 5e799f 72bcdc');
  const petals=pal('5a479c 8164c1 b897ef f4ddee fffadb f9ab49',
                   '353b89 4f54aa 8a74ce b890dd e7bcff ffbe66');
  ridge([[0,149],[83,161],[131,159],[258,195],[326,184],[377,162],[487,161],[W,142]],grass[0],2);
  const ground=x=>Math.round(178-25*Math.cos(x/88)+4*Math.sin(x/19));
  function meadow(start,end,yAt,n) {
    for(let j=0;j<n;j++){
      const x=rand(start,end), y=yAt(x)+rand(-3,29);
      const h=rand(3,17),dx=rand(-4,5);
      line(x,y,dx,-h,pick(grass.slice(0,5)),rand(1,2));
      box(x+dx,y-h,rand(1,3),1,pick(grass.slice(3)));
      if(j%9===0){
        const a=x+dx,b=y-h;
        for(let i=0;i<5;i++) {
          const w=rand(2,4);
          box(a-rand(1,3),b-i*2,w,2,petals[rand(Math.floor(i/2),Math.floor(i/2)+2)]);
        }
      } else if(j%7===0){
        box(x+dx-1,y-h,3,1,petals[4]);box(x+dx,y-h-1,1,3,petals[4]);
        box(x+dx,y-h,1,1,petals[5]);
      }
    }
  }
  meadow(0,375,ground,1580);
  // Wooden terrace, brass telescope with a tripod and a lantern.
  box(360,154,167,48,ink);
  for(let y=155;y<200;y+=8){
    box(362,y,163,7,wood);box(362,y,163,1,rim);box(362,y+5,163,2,bark);
    for(let i=0;i<10;i++)box(rand(364,500),y+rand(1,4),rand(4,19),1,pick([rim,bark]));
  }
  oval(446,172,22,5,bark);oval(394,165,18,3,bark);
  for(const [dx,dy] of [[-16,36],[1,39],[15,35]]) {
    line(400,130,dx,dy,ink,4);
    line(401,131,dx,dy-2,rim,2);
  }
  box(396,128,12,7,ink);box(397,129,10,3,glow);
  poly([[373,103],[421,133],[415,141],[363,116]],ink);
  poly([[374,106],[418,133],[414,139],[366,115]],rim);
  line(374,106,39,24,glow,3);line(375,107,36,21,light);
  for(const [x,y,n] of [[372,102,14],[378,106,13],[401,121,9],[417,131,8]]) {
    line(x,y,-Math.floor(n*.55),n,ink,4);
    line(x+1,y,-Math.floor(n*.55),n,glow,2);
  }
  line(417,135,9,1,ink,3);box(425,132,3,7,ink);box(426,133,1,4,rim);
  const [dark,chestnut,fur,lit,chin,band,shine]=pal(
    '4d2a3b bc4f25 f47c2a ffc265 fff5da b92735 ff5847',
    '2e1c37 90402d db652c ffab4e ffdf9c b02944 f45247');
  // Tail curls down the edge of the boards.
  oval(466,174,15,4,dark);
  line(468,171,13,-6,dark,6);line(481,165,-2,-6,dark,6);
  line(468,172,14,-6,fur,4);line(482,165,-2,-6,chin,4);
  box(471,171,3,4,chestnut);box(477,168,3,4,chestnut);
  oval(451,159,16,17,dark);oval(451,159,15,16,chestnut);
  oval(448,159,13,15,fur);oval(443,159,6,13,lit);
  for(const y of [153,158,163])line(457,y,8,1,chestnut,2);
  for(const x of [436,449]) {oval(x,172,6,3,dark);oval(x,171,5,3,chin);}
  poly([[427,136],[427,120],[438,127],[446,126],[455,119],[456,138]],dark);
  poly([[429,136],[429,124],[437,129],[446,128],[453,123],[454,137]],fur);
  oval(441,137,16,11,dark);oval(441,137,15,10,fur);
  oval(434,136,9,9,lit);oval(429,141,6,4,chin);
  box(423,138,3,2,dark);box(430,133,2,3,dark);
  for(let i=0;i<3;i++)line(436+i*5,127,1,i===1?5:3,chestnut,2);
  for(let i=0;i<2;i++)box(450,135+i*4,6,2,chestnut);
  box(432,145,24,5,band);box(432,145,20,2,shine);
  line(454,146,20,9,band,4);line(454,146,21,8,shine,2);
  box(488,149,15,23,ink);box(490,151,11,18,rim);box(492,153,7,14,glow);box(494,156,3,9,light);
  box(487,167,18,4,ink);box(487,149,18,3,ink);box(490,146,12,4,wood);
  box(493,142,5,6,ink);
  meadow(472,W,x=>Math.round(201-(x-471)*.7),455);
  meadow(0,W,x=>Math.round(218-12*Math.cos(x/46)),1190);
}

export function orbit(night) {
  begin(night, 1467);
  sky(night);
  horizon();
  observatory();
  overlook();
  save(night?'orbit-night':'orbit');
}
