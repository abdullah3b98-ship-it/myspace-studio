import type { Request, Response, NextFunction, RequestHandler } from 'express';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

export function uuidParam(req: Request, name = 'id'): string {
  const v = req.params[name];
  if (!isUuid(v)) throw new HttpError(400, 'Invalid id');
  return v;
}

export function uuidList(v: unknown, field = 'ids', max = 2000): string[] {
  if (!Array.isArray(v) || v.length === 0) throw new HttpError(400, `${field} must be a non-empty array`);
  if (v.length > max) throw new HttpError(400, `Too many items in ${field}`);
  for (const x of v) if (!isUuid(x)) throw new HttpError(400, `Invalid id in ${field}`);
  return [...new Set(v as string[])];
}

export function optUuidList(v: unknown, field = 'ids'): string[] {
  if (v === undefined || v === null) return [];
  if (Array.isArray(v) && v.length === 0) return [];
  return uuidList(v, field);
}

export function str(v: unknown, field: string, { min = 1, max = 255, optional = false } = {}): string {
  if (v === undefined || v === null || v === '') {
    if (optional) return '';
    throw new HttpError(400, `${field} is required`);
  }
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be a string`);
  const s = v.trim();
  if (s.length < min) throw new HttpError(400, `${field} is too short`);
  if (s.length > max) throw new HttpError(400, `${field} is too long`);
  return s;
}

export function cleanName(v: unknown, field = 'name'): string {
  const s = str(v, field, { max: 200 });
  if (/[\\/\u0000-\u001f]/.test(s) || s === '.' || s === '..') throw new HttpError(400, `${field} contains invalid characters`);
  return s;
}

export function contentDisposition(name: string, inline = false) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
