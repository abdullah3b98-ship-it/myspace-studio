import { Router } from 'express';
import crypto from 'node:crypto';
import { one, query } from '../db/pool.js';
import { ah, HttpError, uuidParam, isUuid } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { logActivity } from '../lib/activity.js';
import { ideaToDoc, ideaToSlides } from '../lib/studio/convert.js';

export const ideasRouter = Router();
ideasRouter.use(requireAuth);

export const IDEA_COLORS = ['default', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'] as const;

interface ChecklistItem { id: string; text: string; done: boolean }

function text(v: unknown, field: string, max: number): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be a string`);
  if (v.length > max) throw new HttpError(400, `${field} is too long`);
  return v;
}

function tags(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 20) throw new HttpError(400, 'tags must be an array (max 20)');
  return [...new Set(v.map((t) => String(t).trim().slice(0, 30)).filter(Boolean))];
}

function checklist(v: unknown): ChecklistItem[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 200) throw new HttpError(400, 'checklist must be an array (max 200 items)');
  return v.map((it: any) => ({
    id: typeof it?.id === 'string' && it.id.length <= 40 ? it.id : crypto.randomUUID(),
    text: text(it?.text ?? '', 'checklist item', 500),
    done: !!it?.done,
  }));
}

async function ownedFiles(u: string, v: unknown): Promise<string[]> {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 50) throw new HttpError(400, 'attachedFileIds must be an array (max 50)');
  const ids = [...new Set(v.filter(isUuid))];
  if (!ids.length) return [];
  const rows = await query<{ id: string }>('select id from files where user_id=$1 and id = any($2::uuid[]) and not is_deleted', [u, ids]);
  const ok = new Set(rows.map((r) => r.id));
  return ids.filter((id) => ok.has(id));
}

function parse(b: any, partial: boolean) {
  const out: Record<string, unknown> = {};
  const has = (k: string) => b[k] !== undefined;
  if (!partial || has('title')) out.title = text(b.title, 'title', 200).trim();
  if (!partial || has('content')) out.content = text(b.content, 'content', 50000);
  if (!partial || has('color')) {
    const c = b.color ?? 'default';
    if (!(IDEA_COLORS as readonly string[]).includes(c)) throw new HttpError(400, 'Unknown color');
    out.color = c;
  }
  if (!partial || has('category')) out.category = (text(b.category ?? 'general', 'category', 40).trim() || 'general');
  if (!partial || has('tags')) out.tags = tags(b.tags);
  if (!partial || has('checklist')) out.checklist = JSON.stringify(checklist(b.checklist));
  if (!partial || has('isPinned')) out.is_pinned = !!b.isPinned;
  if (!partial || has('isArchived')) out.is_archived = !!b.isArchived;
  return out;
}

ideasRouter.get('/ideas', ah(async (req, res) => {
  const u = uid(req);
  const where = ['user_id=$1']; const params: unknown[] = [u];
  if (req.query.archived === '1') where.push('is_archived'); else if (req.query.archived !== 'all') where.push('not is_archived');
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    params.push(`%${req.query.q.trim().replace(/[%_\\]/g, (m) => '\\' + m)}%`);
    where.push(`(title ilike $${params.length} or content ilike $${params.length} or checklist::text ilike $${params.length})`);
  }
  if (typeof req.query.category === 'string' && req.query.category) { params.push(req.query.category); where.push(`category=$${params.length}`); }
  if (typeof req.query.tag === 'string' && req.query.tag) { params.push(req.query.tag); where.push(`$${params.length} = any(tags)`); }
  if (typeof req.query.color === 'string' && req.query.color) { params.push(req.query.color); where.push(`color=$${params.length}`); }
  const ideas = await query(`select * from ideas where ${where.join(' and ')} order by is_pinned desc, updated_at desc limit 1000`, params);
  const cats = await query<{ category: string; n: number }>('select category, count(*)::int as n from ideas where user_id=$1 and not is_archived group by category order by category', [u]);
  const tagRows = await query<{ tag: string; n: number }>('select t as tag, count(*)::int as n from ideas, unnest(tags) t where user_id=$1 and not is_archived group by t order by t', [u]);
  res.json({ ideas, categories: cats, tags: tagRows });
}));

ideasRouter.get('/ideas/:id', ah(async (req, res) => {
  const i = await one('select * from ideas where id=$1 and user_id=$2', [uuidParam(req), uid(req)]);
  if (!i) throw new HttpError(404, 'Idea not found');
  res.json({ idea: i });
}));

ideasRouter.post('/ideas', ah(async (req, res) => {
  const u = uid(req);
  const v = parse(req.body ?? {}, false);
  const files = await ownedFiles(u, req.body?.attachedFileIds);
  if (!v.title && !v.content && v.checklist === '[]' && !files.length) throw new HttpError(400, 'An idea needs a title, some text, a checklist item or an attachment', 'empty');
  const i = await one(`insert into ideas (user_id, title, content, color, category, tags, checklist, attached_file_ids, is_pinned, is_archived)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
    [u, v.title, v.content, v.color, v.category, v.tags, v.checklist, files, v.is_pinned, v.is_archived]);
  await logActivity(u, 'idea_create', 'idea', i.id, i.title || null);
  res.status(201).json({ idea: i });
}));

ideasRouter.patch('/ideas/:id', ah(async (req, res) => {
  const u = uid(req); const id = uuidParam(req);
  const cur = await one('select id from ideas where id=$1 and user_id=$2', [id, u]);
  if (!cur) throw new HttpError(404, 'Idea not found');
  const v = parse(req.body ?? {}, true);
  if (req.body?.attachedFileIds !== undefined) v.attached_file_ids = await ownedFiles(u, req.body.attachedFileIds);
  const keys = Object.keys(v);
  if (!keys.length) throw new HttpError(400, 'Nothing to update');
  const sets = keys.map((k, i) => `${k}=$${i + 3}`);
  const i = await one(`update ideas set ${sets.join(', ')}, updated_at=now() where id=$1 and user_id=$2 returning *`, [id, u, ...keys.map((k) => v[k])]);
  res.json({ idea: i });
}));

ideasRouter.delete('/ideas/:id', ah(async (req, res) => {
  const u = uid(req);
  const r = await one('delete from ideas where id=$1 and user_id=$2 returning id, title', [uuidParam(req), u]);
  if (!r) throw new HttpError(404, 'Idea not found');
  await logActivity(u, 'idea_delete', 'idea', r.id, r.title || null);
  res.json({ ok: true });
}));

/** Turn an idea into a Docs or Slides studio project. */
ideasRouter.post('/ideas/:id/convert', ah(async (req, res) => {
  const u = uid(req);
  const idea = await one('select * from ideas where id=$1 and user_id=$2', [uuidParam(req), u]);
  if (!idea) throw new HttpError(404, 'Idea not found');
  const kind = req.body?.kind === 'slides' ? 'slides' : req.body?.kind === 'doc' ? 'doc' : null;
  if (!kind) throw new HttpError(400, 'kind must be "doc" or "slides"');
  const files = idea.attached_file_ids?.length
    ? await query('select id, name, category, mime_type, width, height from files where user_id=$1 and id = any($2::uuid[]) and not is_deleted', [u, idea.attached_file_ids])
    : [];
  const lang = req.body?.lang === 'en' ? 'en' : 'ar';
  const content = kind === 'doc' ? ideaToDoc(idea, files, lang) : ideaToSlides(idea, files, lang);
  const title = idea.title || (lang === 'ar' ? 'فكرة بدون عنوان' : 'Untitled idea');
  const p = await one(`insert into studio_projects (user_id, kind, title, content_json) values ($1,$2,$3,$4) returning *`, [u, kind, title, JSON.stringify(content)]);
  await logActivity(u, 'idea_convert', 'studio_project', p.id, title, { kind });
  res.status(201).json({ project: p });
}));
