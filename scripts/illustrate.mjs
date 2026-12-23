// DLPromo • 晴岬. Rebuild both hand-drawn pixel landscapes with Node 24.
// The artwork has a fixed composition so the clock can use the open sky on
// wide screens and the scene can sit below the controls on portrait screens.
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const W = 544, H = 200;
const pixels = new Uint32Array(W * H);
const word = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function chunk(tag, bytes) {
  const data = Buffer.concat([Buffer.from(tag), bytes]);
  return Buffer.concat([word(bytes.length), data, word(crc32(data))]);
}
function save(name) {
  const data = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) data.writeUIntBE(pixels[y*W+x], y*(1+W*3)+1+x*3, 3);
  }
  const header = Buffer.concat([word(W), word(H), Buffer.from([8,2,0,0,0])]);
  writeFileSync(new URL('../static/' + name + '.png', import.meta.url), Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'), chunk('IHDR',header),
    chunk('IDAT',deflateSync(data, {level:9})), chunk('IEND',Buffer.alloc(0))
  ]));
}
let seed, night;
const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const rand = (a,b) => a+Math.floor(random()*(b-a+1));
const pick = arr => arr[rand(0,arr.length-1)];
const color = (day,dark) => parseInt(night?dark:day,16);
const pal = (day,dark) => (night?dark:day).split(' ').map(c => parseInt(c,16));
function box(x,y,w,h,c) {
  x = Math.round(x); y = Math.round(y);
  const l = Math.max(0,x), r = Math.min(x+w,W);
  if (r <= l) return;
  for(let j=Math.max(0,y);j<Math.min(y+h,H);j++) pixels.fill(c,j*W+l,j*W+r);
}
function oval(x,y,w,h,c) {
  for(let dy=-h;dy<=h;dy++) {
    const r = Math.round(w*Math.sqrt(1-dy*dy/(h*h)));
    box(x-r,y+dy,2*r+1,1,c);
  }
}
function line(x,y,dx,dy,c,width=1) {
  const n=Math.max(1,Math.abs(dx),Math.abs(dy));
  for(let i=0;i<=n;i++) box(x+dx*i/n,y+dy*i/n,width,width,c);
}
function poly(coords,c) {
  const ys=coords.map(p=>p[1]);
  for(let y=Math.min(...ys);y<Math.max(...ys);y++) {
    const xs=[];
    for(let i=0;i<coords.length;i++){
      const [a,b]=coords[i], [d,e]=coords[(i+1)%coords.length];
      if((b>y)!==(e>y)) xs.push(Math.round(a+(d-a)*(y-b)/(e-b)));
    }
    xs.sort((a,b)=>a-b);
    for(let i=0;i<xs.length;i+=2) box(xs[i],y,xs[i+1]-xs[i],1,c);
  }
}
function ridge(points,c,rough=0) {
  for(let i=1;i<points.length;i++) {
    const [x,y]=points[i-1], [u,v]=points[i];
    let jitter=0;
    for(let k=x;k<u;k++) {
      if(rough && random()<.5) jitter=rand(-rough,rough);
      box(k,y+(v-y)*(k-x)/(u-x)+jitter,1,H,c);
    }
  }
}
function sky() {
  const bands=pal('80cce6 8ed4eb 9bdcf0 a9e2f3 b9e8f4 c6edf3 d3f1f2 dff5f0 e8f8ed fffbe5',
                  '111f3b 142644 193151 203b60 28496c 345779 426782 55778e 778b9e b097a2');
  bands.forEach((c,i)=>{
    const y=i*13;
    box(0,y,W,14,c);
    if(i)for(let j=0;j<55;j++) box(rand(0,W),y-rand(1,3),rand(3,20),1,c);
  });
  if(night){
    for(let i=0;i<155;i++) {
      const x=rand(100,W),y=rand(0,96);
      box(x,y,1,1,pick([0xfff6dd,0xb9d4d9,0x728fae]));
      if(i%18===0){box(x-1,y,3,1,0xc8dede);box(x,y-1,1,3,0xffefca);}
    }
    oval(344,40,16,16,0xffefb8);
    oval(337,34,15,15,0x203b60);
  }
  const cloud=pal('a8d7e9 c1e4ef d5eef4 e7f4f5 fffdf2 fffff9',
                  '283d5e 2e4569 345075 405f84 527095 6a88aa');
  function bank(x,y,k,parts) {
    const p=(v)=>Math.round(k*v);
    // Sunlit caps, softened step shadows and broken wisps.
    for(const [u,v,w,h] of parts) {
      const a=x+p(u),b=y-p(v),r=p(w),s=p(h);
      oval(a,b,r,s,cloud[4]); oval(a-p(2),b-p(1),r-1,s-1,cloud[5]);
      oval(a+p(2),b+p(3),r-1,s-2,cloud[4]);
      oval(a+p(5),b+p(5),r-2,Math.max(1,s-3),cloud[3]);
      for(let i=0;i<9;i++){
        const dx=rand(-r+1,r-1);
        const dy=Math.sqrt(1-dx*dx/(r*r))*s;
        oval(a+dx,b-Math.round(dy)+2,rand(2,5),rand(1,3),cloud[4]);
      }
    }
    let left=x+p(parts[0][0]-parts[0][2]), right=x+p(parts.at(-1)[0]+parts.at(-1)[2]);
    for(let i=0;i<Math.round((right-left)*.30);i++) {
      const a=rand(left+5,right-5),b=y+rand(-p(7),p(4));
      oval(a,b,rand(5,13),rand(1,4),pick([cloud[2],cloud[3],cloud[4]]));
    }
    for(let i=0;i<24;i++) box(rand(left-23,right),y+rand(3,11),rand(3,28),1,pick(cloud.slice(2)));
  }
  bank(463,62,1,[[0,0,16,5],[14,5,14,11],[28,11,16,14],[45,19,21,21],[61,32,22,24],[79,34,19,32],[98,9,19,24]]);
  bank(183,51,.86,[[0,0,12,4],[11,5,13,9],[32,11,19,15],[45,15,13,16],[62,4,14,11],[84,1,15,5]]);
  bank(296,87,.83,[[0,0,15,4],[20,3,15,8],[36,10,18,14],[59,1,17,7],[80,0,14,4]]);
  bank(448,95,.7,[[0,1,17,6],[14,5,16,9],[29,17,12,18],[48,13,14,20],[59,9,19,18],[78,5,18,9],[117,1,47,8]]);
  for (let i=0;i<45;i++)box(rand(90,544),rand(96,116),rand(6,49),1,pick(cloud.slice(2)));
  const bird=color('32535d','bdd6df');
  for(const [x,y,k] of [[353,50,2],[373,41,1],[383,55,1],[290,36,1]]) {
    line(x,y,-2*k,-2*k,bird); line(x-2*k,y-2*k,-2*k,0,bird);
    line(x,y,3*k,-3*k,bird);line(x+3*k,y-3*k,2*k,0,bird);
    if(k===2){line(x,y-1,-3,-3,bird);line(x,y-1,5,-5,bird);}
  }
}
function sea() {
  ridge([[0,105],[184,101],[235,90],[248,94],[266,94],[319,117],[361,110],[371,111],[385,106],[414,115],[544,80]],color('98ccd9','3c5774'),1);
  ridge([[0,110],[190,106],[225,100],[241,105],[249,103],[280,112],[290,112],[327,122],[361,118],[399,112],[444,119],[544,90]],color('77b8c7','294862'),1);
  const water=pal('52a7c4 54b4cc 58bdd0 60c6d3 6fd1d6 89dcda 98e0d9',
                  '244966 234c6a 23506e 245670 2a5970 306179 406d83');
  const foam=pal('b1eced e8faec fffef1 87dadd 419ebe','518198 76a0ad cfdbcc 365e79 193853');
  for(let i=0;i<water.length;i++) box(0,119+10*i,W,16,water[i]);
  for(let i=0;i<1400;i++) {
    const x=rand(120,W), y=rand(120,193);
    const shiny=Math.abs(x-(night?345:292)) < (y-114)*.6+rand(1,10);
    const c=shiny?pick(foam.slice(0,3)):pick([foam[3],foam[4],foam[3],foam[0]]);
    box(x,y,rand(1,Math.round((y-88)/7)),1,c);
    if(shiny&&i%9===1)box(x+1,y-1,1,3,foam[2]);
  }
  box(269,119,122,1,foam[1]);
  for(const [x,y,s] of [[318,148,15],[254,133,7],[357,130,5]]){
    box(x-3,y+1,s,1,foam[1]);box(x+2,y+3,3,1,foam[3]);
    const hull=color('2c626e','112c46');
    line(x,y,-s+2,0,hull);box(x-s+4,y+1,s-5,1,hull);
    const u=x-Math.round(s*.45);
    line(u,y-1,0,-s-1,hull);poly([[u-1,y-s],[x-s+1,y-1],[u-1,y-1]],foam[2]);
    poly([[u+1,y-s+3],[x,y-1],[u+1,y-1]],color('fffbd5','87abae'));
    if(s>9)box(u+1,y-s-1,3,2,0xe66045);
  }
}
function cape() {
  const cliff=pal('30546a 486e77 73908b 9ca78f cac69c f1daa8','152a41 203b53 375568 4f6471 726f77 948387');
  const hill=pal('226463 2b7a67 479064 73a557 98bb5e bbd269 dbe785',
                 '112e40 163d4b 21505a 286064 35736e 508478 76a586');
  const edge=[[338,153],[350,149],[358,150],[368,142],[379,143],[393,129],[415,121],[428,114],[454,111],[493,113],[534,109],[544,110]];
  ridge(edge,cliff[0],1);
  for(let i=0;i<66;i++) {
    const x=rand(341,449), y=156-Math.round((x-341)*.31)+rand(-3,3);
    const w=rand(3,9), h=rand(7,19);
    poly([[x,y],[x+w,y-2],[x+w+4,y+h],[x-3,y+h]],pick(cliff.slice(0,3)));
    poly([[x,y],[x+w,y-2],[x+1,y+h-3],[x-2,y+h-1]],pick(cliff.slice(2,6)));
  }
  for(let i=0;i<27;i++)box(rand(332,409),rand(153,159),rand(3,15),1,color('d8f7de','658aa1'));
  ridge([[350,151],[367,145],[383,141],[398,133],[416,122],[430,116],[456,111],[495,112],[543,100],[544,100]],hill[1],2);
  const grass=[[363,147],[387,136],[407,131],[420,121],[435,117],[469,112],[494,116],[544,101]];
  ridge(grass,hill[4],1);
  for(let i=0;i<320;i++){
    const x=rand(375,544), y=Math.round(Math.max(116,148-(x-368)*.34))+rand(0,12);
    box(x,y,rand(1,6),rand(1,2),pick(hill.slice(2)));
  }
  function tree(x,y,h) {
    oval(x,y-h/2,Math.ceil(h/4),Math.ceil(h/2),hill[0]);
    oval(x-1,y-h/2-1,Math.ceil(h/5),Math.floor(h/2)-1,hill[1]);
    box(x-2,y-h+2,1,Math.floor(h/2),hill[3]);
  }
  for(let i=0;i<22;i++) tree(rand(462,543),rand(111,118),rand(7,24));
  tree(421,121,13);tree(417,123,10);tree(398,131,8);
  const [ink,shadow,ivory,white,tile,red,light,glass] = pal('254856 94b7bc fff4d6 fffdf0 a43631 e8563d ff9061 285877',
   '102239 486783 95a9ba bed1cf 782f40 b94845 dc704b ffd079');
  function cottage(x,y,w,h) {
    const a=Math.round(w*.35), s=Math.round(h*.6);
    box(x,y-h,w,h,shadow);box(x,y-h,a*2,h,ivory);
    poly([[x,y-h],[x+a,y-h-s],[x+2*a,y-h]],white);
    poly([[x-1,y-h],[x+a,y-h-s-1],[x+w-a+1,y-h-s-1],[x+w+2,y-h]],tile);
    poly([[x+a,y-h-s],[x+w-a+1,y-h-s],[x+w+1,y-h-1],[x+a*2,y-h-1]],red);
    line(x,y-h,a,-s,light);
    box(x+a-1,y-h+1,2,2,glass);box(x+w-3,y-4,2,4,ink);
    if(w>=13){box(x+2,y-4,3,4,tile); box(x+w-6,y-h-s-3,2,4,ivory);}
  }
  cottage(401,128,13,6);cottage(422,122,18,9);cottage(469,118,23,11);
  cottage(499,116,15,8);cottage(517,115,21,10);
  // A red-and-white lighthouse with a railed lantern gallery and a weather vane.
  const x=451;
  box(x-13,113,29,4,ink);box(x-12,111,26,3,shadow);box(x-12,111,17,3,ivory);
  for(let y=61;y<=111;y++){
    const r=6+Math.floor((y-61)/12);
    const stripe=y>=77&&y<=88;
    box(x-r-1,y,2*r+3,1,ink);box(x-r,y,2*r+1,1,stripe?tile:shadow);
    box(x-r,y,r+3,1,stripe?red:ivory);box(x-r,y,4,1,stripe?light:white);
  }
  for (const y of [67,81,94]) {
    box(x-3,y,4,6,white);box(x-3,y,3,5,ink);box(x-2,y+1,2,3,glass);
  }
  box(x-4,102,6,10,ink);box(x-3,103,4,9,tile);box(x,107,1,1,light);
  box(x-10,58,21,4,ink);box(x-9,59,11,2,red);
  box(x-7,44,15,13,ink);box(x-6,45,13,11,glass);
  for(const u of [-4,1,5])box(x+u,45,1,12,ink);
  box(x-2,47,3,7,0xffc457); box(x-2,48,2,4,0xfff6bd);
  for(let i=-10;i<=10;i+=4)box(x+i,53,1,6,ink);
  box(x-10,53,21,1,ink);box(x-9,42,19,3,ink);
  poly([[x-8,42],[x,35],[x+9,42]],tile);poly([[x-8,42],[x,35],[x+3,42]],red);
  box(x-5,40,4,1,light);box(x-1,32,3,5,ink);box(x,25,1,8,ink);
  poly([[x,25],[x-12,27],[x-5,28],[x-10,30],[x,30]],red);
  poly([[400,139],[420,129],[454,122],[441,117],[447,117],[465,122],[428,132],[407,141]],color('ffdf9e','8d837d'));
  for(let i=0;i<180;i++) {
    const x=rand(405,544), y=Math.round(145-(x-410)*.18)+rand(-6,12);
    oval(x,y,rand(3,11),rand(2,7),pick(hill.slice(0,4)));
  }
}
function foreground() {
  const greens=pal('143f44 1c5450 216556 2a7a57 539443 80b23e a6cd47 d8da59',
                   '0c1d31 11283c 152f42 193c48 205154 2e6661 3b7a69 539477');
  const flowers=pal('de4d39 fa7345 ffb335 fff3b1 ffffee','bb5044 d17651 f0ab51 ebb77f e49a7a');
  function hedge(x,y,w,h) {
    oval(x,y,w,h,greens[1]);
    const n=Math.round(w*h/3);
    for(let i=0;i<n;i++){
      const dx=rand(-w,w),dy=Math.round(-h*Math.sqrt(1-(dx/w)**2))+rand(-2,h+3);
      const shade= Math.max(0, Math.min(7, Math.floor(2-3*dy/h)+rand(-2,1)));
      box(x+dx,y+dy,rand(2,6),rand(2,4),greens[shade]);
    }
  }
  for(let i=0;i<43;i++){
    const x=rand(290,544);hedge(x,Math.round(206-(x-290)*.24)+rand(-9,5),rand(6,23),rand(6,19));
  }
  ridge([[207,201],[305,190],[372,171],[426,168],[489,145],[544,150]],greens[2],2);
  // Wooden fence on a seaside footpath.
  const [dark,mid,lit,rim]=pal('453e3a 825c43 b58355 e5b472','182331 343643 51464a 786056');
  const post=(x,y,h)=>{
    box(x-1,y,11,h,dark);box(x,y,7,h,mid);box(x,y,3,h,lit);
    box(x,y,9,2,rim);box(x+3,y+4,2,2,dark);box(x+1,y+10,1,5,dark);
  };
  line(299,188,245,-36,dark,9);line(299,188,245,-36,mid,6);
  line(299,187,245,-36,rim,2);line(299,189,245,-36,lit,2);
  post(324,176,28);post(379,165,34);post(453,153,38);post(531,142,49);
  // A ginger cat watching the boats.
  const [ink,fur,honey,sun,white]=pal('613f35 c96a32 ef953c ffc263 fff4d4','382f3b 9b503d c37742 f6ac53 d7be9c');
  const x=392,y=148;
  line(x-4,y+20,-12,1,ink,6);line(x-16,y+21,-5,5,ink,6);
  line(x-21,y+26,0,6,ink,6);line(x-21,y+32,4,3,ink,6);
  line(x-4,y+21,-12,1,honey,4);line(x-16,y+22,-4,5,honey,4);
  line(x-20,y+27,0,5,honey,4);line(x-20,y+32,3,3,white,4);
  box(x-14,y+22,2,4,fur);box(x-20,y+28,4,2,fur);
  oval(x+1,y+12,11,12,ink);oval(x+1,y+12,10,11,fur);
  oval(x-1,y+10,8,10,honey); oval(x-6,y+12,4,8,white);
  box(x-8,y+18,4,5,white);
  for(const v of [6,11,16])line(x+3,y+v,6,2,fur,2);
  poly([[x-12,y-3],[x-12,y-15],[x-4,y-10],[x+3,y-10],[x+10,y-15],[x+10,y-2]],ink);
  poly([[x-11,y-2],[x-11,y-13],[x-4,y-8],[x+3,y-8],[x+9,y-13],[x+9,y-2]],honey);
  oval(x-1,y-1,12,8,ink);oval(x-1,y-2,11,8,honey);
  oval(x-3,y-3,8,6,sun);oval(x-10,y+1,3,3,white);
  for(let i=0;i<3;i++)line(x-5+i*4,y-9,1,i===1?5:3,fur,2);
  box(x-14,y-1,2,1,ink);box(x-11,y-4,1,2,ink);
  box(x-8,y+5,17,2,0xa63b30);box(x-7,y+5,11,1,0xf15e42);
  // Tangled blades of grass and drifts of little meadow flowers.
  const ground=x=>Math.round(203-(x-253)*.12+4*Math.sin(x/19)+3*Math.sin(x/7));
  for(let x=226;x<544;x++)box(x,ground(x),1,60,greens[0]);
  for(let i=0;i<1950;i++) {
    const x=rand(225,544),y=ground(x)+rand(-3,26);
    const h=rand(2,11), g=rand(-5,5);
    line(x,y,g,-h,greens[rand(0,5)],rand(1,2));
    box(x+g,y-h,rand(1,3),1,greens[rand(3,7)]);
  }
  for(let i=0;i<115;i++) {
    const x=rand(254,544),y=ground(x)+rand(-9,15),h=rand(2,11);
    if(y<187&&x>=363&&x<=393)continue;
    line(x,y,rand(-3,3),h,pick(greens.slice(3,6)));
    const c=pick(flowers);
    box(x,y,rand(2,4),2,c);box(x+1,y-1,1,3,c);
    box(x+1,y,1,1,flowers[2]);
  }
}
for(night of [false,true]) {
  seed=14;
  sky(); sea(); cape(); foreground();
  save(night?'cape-night':'cape');
}
