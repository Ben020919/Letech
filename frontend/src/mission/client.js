export const companyHours = { start: '10:00', end: '23:00' };
export const tokenKey = 'letech.mission.session';
export const pendingKey = 'letech.mission.pending';
export async function request(
  api,
  path,
  data,
  token = localStorage.getItem(tokenKey),
) {
  const response = await fetch(api + '/api/mission/' + path, {
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    method: data ? 'POST' : 'GET',
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(25000),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.error)
    throw Object.assign(
      new Error(
        json.error ||
          (typeof json.detail === 'string'
            ? json.detail
            : '暫時無法連線，請稍後再試'),
      ),
      { status: response.status },
    );
  return json;
}
function bytes(s) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  );
}
function encode(b) {
  return btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
export async function keyAuth(api, name, create) {
  if (!window.PublicKeyCredential) throw new Error('此裝置未支援通行密鑰');
  const path = create ? 'change' : 'login';
  const action = create ? 'register' : 'authenticate';
  const opts = await request(api, path, { action: action + 'Options', name });
  opts.challenge = bytes(opts.challenge);
  if (opts.user) opts.user.id = bytes(opts.user.id);
  for (const c of opts.allowCredentials || []) c.id = bytes(c.id);
  const c = await navigator.credentials[create ? 'create' : 'get']({
    publicKey: opts,
  });
  const response = {};
  for (const k of [
    'clientDataJSON',
    'authenticatorData',
    'signature',
    'userHandle',
    'attestationObject',
  ]) {
    if (c.response[k]) response[k] = encode(c.response[k]);
  }
  return request(api, path, {
    action,
    name,
    credential: { id: c.id, type: c.type, rawId: encode(c.rawId), response },
  });
}
export async function push(api, key) {
  if (
    !('serviceWorker' in navigator) ||
    !window.PushManager ||
    !window.Notification
  )
    throw new Error(
      '請用支援通知的瀏覽器。iPhone 請先加入主畫面，再從圖示開啟。',
    );
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error('請在裝置設定允許通知');
  await navigator.serviceWorker.register('/mission-sw.js');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && encode(sub.options.applicationServerKey) !== key) {
    await sub.unsubscribe();
    sub = null;
  }
  sub =
    sub ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytes(key),
    }));
  await request(api, 'change', {
    action: 'subscribe',
    test: true,
    subscription: sub.toJSON(),
  });
}
export const roles = { PT: '兼職', FT: '全職', ADMIN: '主管' };
export const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const shiftDate = (date, n) =>
  new Date(Date.parse(date) + 86400000 * n).toISOString().slice(0, 10);
export const tm = (s) => s?.slice(11, 16) || '—';
export const pct = (a, b) => (b ? Math.round((a * 100) / b) : 0);
export const groupStatus = (t, b) =>
  t.closed
    ? '已完成'
    : b.day < b.today ||
        (b.day === b.today && b.clock.slice(11, 16) >= t.deadline)
      ? '已逾時'
      : Object.values(t.crew).some((c) => c.started)
        ? '進行中'
        : Object.keys(t.crew).length < t.need
          ? '待分配'
          : '未開始';

export const needsHomeScreen =
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
  !navigator.standalone &&
  !window.matchMedia('(display-mode: standalone)').matches;
