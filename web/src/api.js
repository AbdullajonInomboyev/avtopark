export class ApiError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

let onUnauthorized = () => {};
// Tanlangan bo'lim har so'rovga sarlavha bo'lib qo'shiladi
let section = '';
export const setApiSection = (s) => { section = s || ''; };
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(section ? { 'x-section': section } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* bo'sh javob */ }
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/')) onUnauthorized();
    throw new ApiError(res.status, data?.error || 'server_error');
  }
  return data;
}

export const get = (u) => api('GET', u);
export const post = (u, b = {}) => api('POST', u, b);
export const put = (u, b = {}) => api('PUT', u, b);
export const del = (u) => api('DELETE', u);

/// Faylni yuklab olish (Excel, zaxira nusxa).
export async function download(url, fallbackName) {
  const res = await fetch(url, { credentials: 'same-origin', headers: section ? { 'x-section': section } : {} });
  if (!res.ok) {
    let code = 'server_error';
    try { code = (await res.json()).error; } catch { /* */ }
    throw new ApiError(res.status, code);
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename="?([^";]+)"?/.exec(cd);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = m ? m[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
