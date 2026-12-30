// Created by WebViewCompat for the main document's exact origin.
(() => {
  'use strict';
  const channel = window.DLPromoHost;
  const pending = new Map();
  let sequence = 0;
  channel.onmessage = event => {
    const {id, value} = JSON.parse(event.data);
    pending.get(id)?.(value);
    pending.delete(id);
  };
  function send(action, params = {}, id = 0) {
    const message = JSON.stringify({...params, action, id});
    if (message.length > 300000) throw new Error('消息过长');
    channel.postMessage(message);
  }
  function request(action, params) {
    return new Promise(resolve => {
      const id = ++sequence;
      pending.set(id, resolve);
      try { send(action, params, id); }
      catch { pending.delete(id); resolve(false); }
    });
  }
  window.dlAndroid = {local:location.origin === 'https://appassets.androidplatform.net', send, request};
  if (location.pathname !== '/') return;
  if (!Object.hasOwn || !AbortSignal.timeout || !Array.prototype.at || !CSS.supports('height', '100dvh')) {
    send('incompatible');
  }
  // Insert before app.js sets up the common modal stack and focus trap.
  if (dlAndroid.local) document.body.insertAdjacentHTML('beforeend',
    '<div class="modal" id="cloudModal"><div class="modal-panel">' +
    '<div class="modal-top">连接云端<button class="x">✕</button></div>' +
    '<form class="modal-body" id="cloudForm"><label>DLPromo 服务地址' +
    '<input id="cloudOrigin" type="url" placeholder="https://…" required autocomplete="off" ' +
    'inputmode="url" autocapitalize="none" spellcheck="false" maxlength="300"></label>' +
    '<p class="feature-note">只连接你信任的 HTTPS 服务。登录后使用该服务的数据，本机记录、设置和计划单独保留，不会自动上传。</p>' +
    '<p class="feature-note danger" role="alert" id="cloudError" hidden></p>' +
    '<div class="modal-acts"><button class="btn primary" type="submit">继续</button>' +
    '<button class="btn" type="button" data-close>取消</button></div></form></div></div>');
})();
