export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

/** Turn a non-JSON / empty error response (proxy 502/503/504 while the server restarts) into a readable message. */
export function errorFrom(status: number, data: any): { message: string; code?: string } {
  const raw = typeof data?.error === 'string' ? data.error : '';
  const looksHtml = /^\s*</.test(raw);
  if (!raw || looksHtml) {
    if (status === 502 || status === 503 || status === 504 || status === 0) return { message: 'The server is busy or restarting — please try again in a moment', code: 'unavailable' };
    if (status === 413) return { message: 'File too large', code: 'too_large' };
    return { message: `HTTP ${status}`, code: data?.code };
  }
  return { message: raw, code: data?.code };
}

export async function api<T = any>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let r: Response;
  try {
    r = await fetch(url, { method, headers, body: payload, credentials: 'same-origin', ...init });
  } catch {
    throw new ApiError(0, 'network', 'network');
  }
  const text = await r.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!r.ok) {
    if (r.status === 401 && !url.startsWith('/api/auth/')) window.dispatchEvent(new Event('ms:unauthorized'));
    { const e = errorFrom(r.status, data); throw new ApiError(r.status, e.message, e.code); }
  }
  return data as T;
}

export const get = <T = any>(u: string) => api<T>('GET', u);
export const post = <T = any>(u: string, b?: unknown) => api<T>('POST', u, b ?? {});
export const patch = <T = any>(u: string, b?: unknown) => api<T>('PATCH', u, b ?? {});
export const put = <T = any>(u: string, b?: unknown) => api<T>('PUT', u, b ?? {});
export const del = <T = any>(u: string, b?: unknown) => api<T>('DELETE', u, b);

/** XHR upload with progress (fetch has no upload progress events). */
export function xhrUpload(url: string, form: FormData, onProgress: (loaded: number, total: number) => void, signal?: AbortSignal): Promise<any> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    x.withCredentials = true;
    x.upload.onprogress = (e) => onProgress(e.loaded, e.total);
    x.onload = () => {
      let data: any = null; try { data = JSON.parse(x.responseText); } catch { /* */ }
      if (x.status >= 200 && x.status < 300) resolve(data);
      else { const e = errorFrom(x.status, data); reject(new ApiError(x.status, e.message, e.code)); }
    };
    x.onerror = () => reject(new ApiError(0, 'network', 'network'));
    x.onabort = () => reject(new ApiError(0, 'canceled', 'canceled'));
    signal?.addEventListener('abort', () => x.abort(), { once: true });
    x.send(form);
  });
}

export const fileUrl = (id: string, download = false) => `/api/files/${id}/content${download ? '?download=1' : ''}`;
export const thumbUrl = (id: string, v?: string) => `/api/files/${id}/thumb${v ? `?v=${encodeURIComponent(v)}` : ''}`;
