import path from 'node:path';

export type Category = 'image' | 'video' | 'audio' | 'gif' | 'pdf' | 'archive' | 'document' | 'project' | 'other';

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp',
  avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml', ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv', flv: 'video/x-flv', '3gp': 'video/3gpp', mpeg: 'video/mpeg', mpg: 'video/mpeg', ts: 'video/mp2t',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/opus', m4a: 'audio/mp4',
  aac: 'audio/aac', wma: 'audio/x-ms-wma', aiff: 'audio/aiff', aif: 'audio/aiff',
  pdf: 'application/pdf',
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed', tar: 'application/x-tar', gz: 'application/gzip', tgz: 'application/gzip', bz2: 'application/x-bzip2', xz: 'application/x-xz',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', rtf: 'application/rtf', json: 'application/json', xml: 'application/xml', html: 'text/html', htm: 'text/html',
  epub: 'application/epub+zip',
};

const PROJECT_EXT = new Set(['psd', 'ai', 'xd', 'fig', 'sketch', 'aep', 'prproj', 'drp', 'fcpx', 'blend', 'c4d', 'max', 'ma', 'mb', 'fbx', 'obj', 'glb', 'gltf', 'stl', 'aup3', 'als', 'flp', 'logicx', 'ptx', 'kra', 'xcf', 'indd', 'afphoto', 'afdesign', 'procreate', 'unitypackage', 'uproject', 'sln', 'csproj', 'veg', 'kdenlive', 'mlt', 'cdr', 'dwg', 'dxf', 'skp']);
const DOC_EXT = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'txt', 'md', 'csv', 'rtf', 'json', 'xml', 'pages', 'numbers', 'key', 'epub', 'html', 'htm', 'log', 'yaml', 'yml']);
const ARCHIVE_EXT = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz']);

export function extOf(name: string) {
  return path.extname(name).slice(1).toLowerCase();
}

export function guessMime(name: string, provided?: string): string {
  const ext = extOf(name);
  if (EXT_MIME[ext]) return EXT_MIME[ext];
  if (provided && /^[\w.+-]+\/[\w.+-]+$/.test(provided) && provided !== 'application/octet-stream') return provided;
  return 'application/octet-stream';
}

export function categorize(name: string, mime: string): Category {
  const ext = extOf(name);
  if (mime === 'image/gif' || ext === 'gif') return 'gif';
  if (PROJECT_EXT.has(ext)) return 'project';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (ARCHIVE_EXT.has(ext)) return 'archive';
  if (DOC_EXT.has(ext) || mime.startsWith('text/')) return 'document';
  return 'other';
}

/** MIME types that must never be rendered inline from our origin. */
export function isUnsafeInline(mime: string) {
  return /html|xml|svg|javascript|ecmascript|x-sh|wasm/i.test(mime);
}
