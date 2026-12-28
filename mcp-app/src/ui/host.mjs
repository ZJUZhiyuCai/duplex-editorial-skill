/** Minimal SEP-1865 postMessage transport. Runtime schema validation stays on the server. */
export function createHost(onNotification, onTeardown) {
  let seq = 0;
  const pending = new Map();
  const send = payload => window.parent.postMessage({ jsonrpc: '2.0', ...payload }, '*');
  function request({ method, params }) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`宿主响应超时 · ${method}`));
      }, method === 'tools/call' ? 100000 : 15000);
      pending.set(id, { resolve, reject, timer });
      send({ id, method, params });
    });
  }
  window.addEventListener('message', async ({ source, data }) => {
    if (source !== window.parent || data?.jsonrpc !== '2.0' || Array.isArray(data)) return;
    const { method, params, id, result, error } = data;
    if (!method) {
      const call = pending.get(id);
      if (!call) return;
      clearTimeout(call.timer);
      pending.delete(id);
      if (error) call.reject(new Error(error.message));
      else call.resolve(result);
    } else if (id === undefined) {
      if (method.startsWith('ui/notifications/')) onNotification(method.slice('ui/notifications/'.length), params);
    } else if (method === 'ui/resource-teardown' || method === 'ping') {
      if (method === 'ui/resource-teardown') await onTeardown();
      send({ id, result: {} });
    } else send({ id, error: { code: -32601, message: 'Method not found' } });
  });
  const call = method => params => request({ method, params });
  return {
    request, callServerTool: call('tools/call'), sendMessage: call('ui/message'), updateModelContext: call('ui/update-model-context'),
    async connect() {
      const init = await call('ui/initialize')({
        protocolVersion: '2026-01-26', appInfo: { name: 'Duplex Editorial Workbench', version: '2.2.0' }, appCapabilities: {},
      });
      send({ method: 'ui/notifications/initialized', params: {} });
      const notifySize = () => send({ method: 'ui/notifications/size-changed', params: {
        width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
      } });
      new ResizeObserver(notifySize).observe(document.documentElement);
      return init;
    },
  };
}

export function applyContext(ctx) {
  if (ctx?.theme) document.documentElement.dataset.theme = ctx.theme;
  for (const [key, val] of Object.entries(ctx?.styles?.variables || {})) {
    if (key.startsWith('--')) document.documentElement.style.setProperty(key, val);
  }
}
