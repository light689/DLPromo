/* 只缓存应用资源；API 读写由页面缓存与持久化队列处理。 */
const CACHE = 'dlpromo-shell-v16';
const SHELL = [
  '/', '/static/mark.svg', '/static/still-life.svg', '/static/dm-sans.woff2', '/static/cape.png', '/static/cape-night.png',
  '/static/valley.png', '/static/valley-night.png', '/static/study.png', '/static/study-night.png',
  '/static/orbit.png', '/static/orbit-night.png', '/static/glyphs.svg',
  '/static/scenes.js', '/static/scenes.css', '/static/garden.svg',
  '/static/planner.js', '/static/planner.css',
  '/static/archive.js', '/static/archive.css',
  '/static/report.js', '/static/report.css',
  '/static/exam.svg', '/static/exam-sync.js',
  '/static/backup.js',
  '/static/ticket.js',
  '/static/timing.js', '/static/timer-tools.js', '/static/timers.css',
  '/static/desk.css', '/static/desk.js', '/static/exams.js', '/static/style.css', '/static/app.js', '/static/features.js',
  '/static/theme.js', '/static/themes.css', '/static/dseg7.woff2', '/static/manifest.webmanifest', '/static/icon-192.png', '/static/icon-512.png'];
self.addEventListener('install',event => {
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(SHELL.map(url => new Request(url, {cache:'reload',redirect:'error'}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate',event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // 旧版页面没有 controllerchange 监听，需要一次迁移刷新才能摆脱旧缓存。
    const legacy = keys.includes('dlpromo-shell-v2');
    await Promise.all(keys.filter(key => /^dlpromo-(shell|cloud)-v/.test(key) && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
    if (legacy) {
      const clients = await self.clients.matchAll({type: 'window'});
      await Promise.all(clients.map(client => client.navigate(client.url).catch(() => {})));
    }
  })());
});
self.addEventListener('fetch',event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const navigation=event.request.mode==='navigate';
  // 仅应用入口能写入首页缓存。直接打开图片、登录页、API 或未知路径均由服务端处理。
  if (navigation ? url.pathname!=='/' : url.pathname==='/' || !SHELL.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = navigation ? '/' : event.request;
    try {
      const response = await fetch(new Request(event.request, {cache: 'no-cache'}));
      if (response.redirected || response.type==='opaqueredirect') return response;
      if (response.status>=500) throw new Error('Shell request failed');
      if (response.status!==200) return response;
      // 缓存写入失败不应影响在线使用。
      await cache.put(key, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      const cached = await cache.match(key);
      if (cached) return cached;
      throw error;
    }
  })());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const app=windows.find(client=>new URL(client.url).pathname==='/');
    if (app) await app.focus();
    else await self.clients.openWindow('/');
  })());
});
