# MYSPACE STUDIO

**استوديو ملفاتك الشخصي — خزّن، عدّل، صدّر، وشارك.**
منصة تخزين سحابي شخصية + استوديو وسائط: رفع الملفات (متعدد، مجزّأ، سحب وإفلات)، مجلدات، معاينة الصور/الفيديو/الصوت/PDF، تحويل جودة الفيديو بـ FFmpeg (من 2160p حتى 144p، فقط الجودات الأقل من أو تساوي الأصل)، تصدير الصور والصوت بصيغ مختلفة، تنزيل ZIP، روابط مشاركة، ملف شخصي عام، ولوحة تحكم.
الواجهة عربية (RTL) افتراضياً مع الإنجليزية، داكنة افتراضياً مع وضع فاتح، ومتجاوبة مع الجوال.

---

## Features

| Area | What works |
|---|---|
| Accounts | Sign up / log in (email or username), log out, forgot & reset password (email via SMTP if configured), profile, avatar, bio, public profile toggle, change password (revokes other sessions), delete account (removes all data) |
| Uploads | Multi-file, drag & drop anywhere, chunked + resumable-per-chunk uploads with retry for large files, per-file progress / speed / cancel, quota enforcement, duplicate detection |
| File management | Folders (nested, breadcrumbs), rename, move, copy, bulk actions, favorites, tags, notes, search, filters, sort, grid / list, trash with restore & permanent delete |
| Viewers | Image (zoom, pan, rotate, fit / 100%), video (switch between converted qualities), audio player bar with queue / shuffle / loop, PDF, text |
| Video quality | FFmpeg conversion to 2160p · 1440p · 1080p · 720p · 480p · 360p · 240p · 144p — only qualities ≤ the source are offered, with estimated output size; aspect ratio & portrait preserved; the original is never modified |
| Export | Images → JPG / PNG / WEBP (quality, resize); audio → MP3 / WAV / FLAC / OGG / M4A (bitrate); video → MP4 / WEBM; ZIP of files, folders and albums |
| Downloads & Exports center | Real browser downloads with progress / speed / cancel / retry, server job queue with progress, cancel, retry, history |
| Sharing | Per-file share links (optional expiry & password-free revoke), public albums, public profile showing public files |
| Collections | Photo albums, audio/video playlists |
| Dashboard | Storage usage & breakdown chart, recent files, activity log |

### Pages (17)
Landing · Sign Up · Login · Forgot Password (+ Reset) · Dashboard · My Files · Photos · Videos · Audio · GIF Gallery · Documents · Favorites · Shared Files · Downloads & Exports · Trash · Public Profile · Settings

## Stack

- **Server:** Node 22+, Express 5, TypeScript, PostgreSQL (`pg`), FFmpeg / ffprobe, sharp, archiver
- **Client:** React 19, Vite, Tailwind CSS 4, React Router, Recharts, lucide-react
- **Auth:** scrypt password hashing (per-user salt, `timingSafeEqual`), HMAC-SHA256 JWT (`JWT_SECRET`) in an HttpOnly cookie *or* `Authorization: Bearer`, token versioning for revocation, every query scoped by `user_id`
- **Storage:** file bytes are stored in PostgreSQL (`file_blobs`, chunked `bytea`) behind a `BlobStorage` interface (`server/src/lib/storage.ts`) with an LRU disk cache — no external object store needed. Schema is created/migrated automatically on startup.

## Run locally

```bash
# requirements: Node 22+, PostgreSQL, ffmpeg + ffprobe on PATH
npm run install:all
export DATABASE_URL=postgres://user@localhost:5432/myspace
export JWT_SECRET=$(openssl rand -hex 32)
npm run build && npm start            # http://localhost:3000
# or during development:
npm run dev:server   # :3000
npm run dev:client   # :5173 (proxies /api)
```

## Tests

```bash
npm test                                                   # unit tests (FFmpeg, ZIP, auth, …)
TEST_DATABASE_URL=postgres://… npm test                    # + full API flow (DROPS the public schema of that DB!)
BASE=http://localhost:3000 npm run e2e                     # browser E2E (needs Chrome + `npm i` in e2e/)
```

## Environment variables

| Name | Default | Notes |
|---|---|---|
| `DATABASE_URL` | — | **required** |
| `JWT_SECRET` | random per boot | **set it** in production, otherwise sessions reset on restart |
| `PORT` | 3000 | |
| `STORAGE_QUOTA_BYTES` | 1073741824 | per user |
| `MAX_UPLOAD_BYTES` | 524288000 | per file |
| `JOB_CONCURRENCY` | 1 | parallel FFmpeg jobs |
| `CACHE_MAX_BYTES` | 2 GB | local blob cache |
| `PUBLIC_URL` | `RENDER_EXTERNAL_URL` | used in reset-password emails |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` `SMTP_FROM` | — | optional; without them the reset link is written to the server log and the UI says no email is sent |

## Deploy (Render)

`render.yaml` is a Render Blueprint: a free Docker web service (the `Dockerfile` installs FFmpeg) wired to a free Render PostgreSQL via `fromDatabase` (`DATABASE_URL`) with an auto-generated `JWT_SECRET`. On Render the per-user quota is set to 500 MB and the per-file limit to 200 MB because the free database is 1 GB.

Live: https://myspace-studio.onrender.com
