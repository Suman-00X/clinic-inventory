'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Options = { method?: string; body?: unknown; form?: FormData };
export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && path !== '/auth/login' && location.pathname !== '/login') location.assign('/login');
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'The server is not responding. Please try again.');
  return data;
}

/** Loads a path, keeping the last data on screen while a new one loads. */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(path));
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const run = ++latest.current;
    if (!path) return setLoading(false);
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (run === latest.current) {
        setData(d);
        setError('');
      }
    } catch (e) {
      if (run === latest.current) setError((e as Error).message);
    } finally {
      if (run === latest.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload };
}

/** Shrinks photos before upload; PDFs and anything unreadable go as they are. */
export async function uploadProof(file: File): Promise<{ id: string; mime: string }> {
  let blob: Blob = file;
  if (file.type.startsWith('image/')) {
    try {
      const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const small = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
      if (small && small.size < file.size) blob = small;
    } catch {
      /* the server checks the file */
    }
  }
  const form = new FormData();
  form.append('file', blob, 'proof');
  return api('/proofs', { form });
}
