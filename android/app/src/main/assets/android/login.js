// Use the existing Worker login/activation protocol. No password or session
// token is passed to the app bridge, persisted in preferences, or logged.
(() => {
  'use strict';
  const form = document.querySelector('form');
  const status = form.querySelector('[role=alert]');
  const submit = form.querySelector('button');
  const setup = location.pathname === '/setup';
  document.getElementById('instance').textContent = location.origin;

  function leave() {
    if (setup) location.replace('/login');
    else dlAndroid.send('profile');
    return 'handled';
  }
  dlAndroid.back = leave;
  form.querySelector('a').onclick = event => {
    event.preventDefault();
    location.replace(setup ? '/login' : '/setup');
  };
  document.getElementById('local').onclick = event => {
    event.preventDefault();
    dlAndroid.send('profile');
  };

  async function connect(post) {
    submit.disabled = true;
    status.textContent = post ? '正在验证…' : '正在连接…';
    try {
      if (post) {
        const result = await fetch(location.pathname, {
          method:'POST', body:new URLSearchParams(new FormData(form)),
          mode:'same-origin', signal:AbortSignal.timeout(15000)
        });
        const error = new URL(result.url).searchParams.get('error');
        if (error) {
          status.textContent = error === 'limit' ? '尝试次数过多，请在 10 分钟后重试。' :
            '账号、密码或激活码有误，或已完成激活。';
          return;
        }
        if (!result.ok) throw new Error();
      }
      const health = await fetch('/api/health',{mode:'same-origin',signal:AbortSignal.timeout(10000)});
      if (health.status === 401) {
        status.textContent = post ? '登录未成功，请核对信息后重试。' : '';
        return;
      }
      const data = await health.json();
      if (!health.ok || !data.ok || !data.db) throw new Error();
      if (await dlAndroid.request('connected')) location.replace('/');
    } catch {
      status.textContent = '无法连接 DLPromo，请检查网络和服务地址。';
    } finally {
      submit.disabled = false;
    }
  }
  form.onsubmit = event => { event.preventDefault(); connect(true); };
  if (!setup) connect(false);
})();
