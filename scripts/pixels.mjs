// Drawing primitives shared by the 544 × 200 pixel landscapes.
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
function begin(isNight, initialSeed) {
  night = isNight;
  seed = initialSeed;
  pixels.fill(0);
}
export { W, H, begin, save, random, rand, pick, color, pal, box, oval, line, poly, ridge };
