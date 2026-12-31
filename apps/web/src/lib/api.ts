export class ApiError extends Error {
  status: number;
  code: number;
  data: any;
  constructor(status: number, message: string, code = 0, data: any = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

type Opts = {
  method?: string;
  body?: any;
  formData?: FormData;
  headers?: Record<string, string>;
  noRefresh?: boolean;
};

async function refreshSession(): Promise<boolean> {
  try {
    const r = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
    return r.ok;
  } catch {
    return false;
  }
}

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const doFetch = () => {
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    let body: BodyInit | undefined;
    if (opts.formData) body = opts.formData;
    else if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    return fetch(path, { method: opts.method || 'GET', headers, body, credentials: 'include' });
  };
  let res = await doFetch();
  if (res.status === 401 && !opts.noRefresh && !path.startsWith('/api/auth/')) {
    const ok = await refreshSession();
    if (ok) res = await doFetch();
    if (res.status === 401) window.dispatchEvent(new CustomEvent('dc:unauthorized'));
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    throw new ApiError(res.status, json?.message || `Request failed (${res.status})`, json?.code ?? 0, json);
  }
  return json as T;
}

export const get = <T = any>(path: string) => api<T>(path);
export const post = <T = any>(path: string, body?: any) => api<T>(path, { method: 'POST', body });
export const patch = <T = any>(path: string, body?: any) => api<T>(path, { method: 'PATCH', body });
export const put = <T = any>(path: string, body?: any) => api<T>(path, { method: 'PUT', body });
export const del = <T = any>(path: string, body?: any) => api<T>(path, { method: 'DELETE', body });

export interface UploadedAttachment {
  id: string;
  filename: string;
  contentType: string | null;
  size: number;
  url: string;
  width: number | null;
  height: number | null;
  spoiler: boolean;
  description: string | null;
}

export async function uploadAttachments(files: File[]): Promise<UploadedAttachment[]> {
  const fd = new FormData();
  for (const f of files) fd.append('files', f, f.name);
  const res = await api<{ attachments: UploadedAttachment[] }>('/api/upload/attachments', { formData: fd, method: 'POST' });
  return res.attachments;
}

export function errMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}
