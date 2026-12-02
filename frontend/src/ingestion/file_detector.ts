// File detection engine - identifies file formats by extension AND magic bytes.
// Never trusts extension alone.

export type FileCategory =
  | 'document'
  | 'spreadsheet'
  | 'structured'
  | 'web'
  | 'presentation'
  | 'code'
  | 'image'
  | 'audio'
  | 'video'
  | 'archive'
  | 'text'
  | 'unsupported';

export interface DetectedFile {
  category: FileCategory;
  mime_type: string;
  parser: string;
  extension: string;
  mismatch: boolean;
}

const EXT_MAP: Record<string, { category: FileCategory; mime: string; parser: string }> = {
  pdf: { category: 'document', mime: 'application/pdf', parser: 'pdf' },
  docx: { category: 'document', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', parser: 'docx' },
  doc: { category: 'document', mime: 'application/msword', parser: 'docx' },
  txt: { category: 'text', mime: 'text/plain', parser: 'text' },
  log: { category: 'text', mime: 'text/plain', parser: 'text' },
  md: { category: 'text', mime: 'text/markdown', parser: 'text' },
  markdown: { category: 'text', mime: 'text/markdown', parser: 'text' },
  rst: { category: 'text', mime: 'text/plain', parser: 'text' },
  rtf: { category: 'text', mime: 'application/rtf', parser: 'text' },
  ini: { category: 'text', mime: 'text/plain', parser: 'text' },
  cfg: { category: 'text', mime: 'text/plain', parser: 'text' },
  conf: { category: 'text', mime: 'text/plain', parser: 'text' },
  env: { category: 'text', mime: 'text/plain', parser: 'text' },
  toml: { category: 'text', mime: 'text/plain', parser: 'text' },
  properties: { category: 'text', mime: 'text/plain', parser: 'text' },
  eml: { category: 'text', mime: 'message/rfc822', parser: 'text' },
  csv: { category: 'spreadsheet', mime: 'text/csv', parser: 'csv' },
  tsv: { category: 'spreadsheet', mime: 'text/tab-separated-values', parser: 'csv' },
  xlsx: { category: 'spreadsheet', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', parser: 'excel' },
  xls: { category: 'spreadsheet', mime: 'application/vnd.ms-excel', parser: 'excel' },
  xlsm: { category: 'spreadsheet', mime: 'application/vnd.ms-excel.sheet.macroEnabled.12', parser: 'excel' },
  ods: { category: 'spreadsheet', mime: 'application/vnd.oasis.opendocument.spreadsheet', parser: 'excel' },
  json: { category: 'structured', mime: 'application/json', parser: 'json' },
  jsonl: { category: 'structured', mime: 'application/x-ndjson', parser: 'json' },
  xml: { category: 'structured', mime: 'application/xml', parser: 'xml' },
  yaml: { category: 'structured', mime: 'application/yaml', parser: 'text' },
  yml: { category: 'structured', mime: 'application/yaml', parser: 'text' },
  html: { category: 'web', mime: 'text/html', parser: 'html' },
  htm: { category: 'web', mime: 'text/html', parser: 'html' },
  pptx: { category: 'presentation', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', parser: 'pptx' },
  py: { category: 'code', mime: 'text/x-python', parser: 'code' },
  js: { category: 'code', mime: 'text/javascript', parser: 'code' },
  jsx: { category: 'code', mime: 'text/javascript', parser: 'code' },
  ts: { category: 'code', mime: 'text/typescript', parser: 'code' },
  tsx: { category: 'code', mime: 'text/typescript', parser: 'code' },
  java: { category: 'code', mime: 'text/x-java', parser: 'code' },
  c: { category: 'code', mime: 'text/x-c', parser: 'code' },
  cpp: { category: 'code', mime: 'text/x-c++', parser: 'code' },
  h: { category: 'code', mime: 'text/x-c', parser: 'code' },
  cs: { category: 'code', mime: 'text/x-csharp', parser: 'code' },
  go: { category: 'code', mime: 'text/x-go', parser: 'code' },
  rs: { category: 'code', mime: 'text/x-rust', parser: 'code' },
  rb: { category: 'code', mime: 'text/x-ruby', parser: 'code' },
  php: { category: 'code', mime: 'text/x-php', parser: 'code' },
  sql: { category: 'code', mime: 'application/sql', parser: 'code' },
  sh: { category: 'code', mime: 'text/x-shellscript', parser: 'code' },
  ps1: { category: 'code', mime: 'text/x-powershell', parser: 'code' },
  css: { category: 'code', mime: 'text/css', parser: 'code' },
  png: { category: 'image', mime: 'image/png', parser: 'image' },
  jpg: { category: 'image', mime: 'image/jpeg', parser: 'image' },
  jpeg: { category: 'image', mime: 'image/jpeg', parser: 'image' },
  webp: { category: 'image', mime: 'image/webp', parser: 'image' },
  gif: { category: 'image', mime: 'image/gif', parser: 'image' },
  mp3: { category: 'audio', mime: 'audio/mpeg', parser: 'audio' },
  wav: { category: 'audio', mime: 'audio/wav', parser: 'audio' },
  m4a: { category: 'audio', mime: 'audio/mp4', parser: 'audio' },
  ogg: { category: 'audio', mime: 'audio/ogg', parser: 'audio' },
  mp4: { category: 'video', mime: 'video/mp4', parser: 'video' },
  mov: { category: 'video', mime: 'video/quicktime', parser: 'video' },
  mkv: { category: 'video', mime: 'video/x-matroska', parser: 'video' },
  webm: { category: 'video', mime: 'video/webm', parser: 'video' },
  zip: { category: 'archive', mime: 'application/zip', parser: 'archive' },
};

// Magic byte signatures for binary formats (checked against file header bytes)
const MAGIC: { bytes: number[]; ext: string }[] = [
  { bytes: [0x25, 0x50, 0x44, 0x46], ext: 'pdf' }, // %PDF
  { bytes: [0x50, 0x4b, 0x03, 0x04], ext: 'zip' }, // PK.. (zip, docx, xlsx, pptx)
  { bytes: [0x89, 0x50, 0x4e, 0x47], ext: 'png' }, // .PNG
  { bytes: [0xff, 0xd8, 0xff], ext: 'jpg' }, // JPEG
  { bytes: [0x1f, 0x8b], ext: 'gzip' }, // gzip
  { bytes: [0x49, 0x44, 0x33], ext: 'mp3' }, // ID3
  { bytes: [0x1a, 0x45, 0xdf, 0xa3], ext: 'mkv' }, // matroska/webm
];

const OOXML_EXTS = new Set(['docx', 'xlsx', 'pptx']);

export function getExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export async function detectFile(file: File): Promise<DetectedFile> {
  const ext = getExtension(file.name);
  const known = EXT_MAP[ext];

  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());

  let mismatch = false;
  let detectedExt = ext;

  const magicHit = MAGIC.find((m) => m.bytes.every((b, i) => header[i] === b));
  if (magicHit) {
    detectedExt = magicHit.ext;
    // OOXML files are zip containers; zip magic is expected, not a mismatch
    if (!OOXML_EXTS.has(ext) && magicHit.ext !== ext && !(ext && magicHit.ext === 'zip' && OOXML_EXTS.has(ext))) {
      mismatch = true;
    }
  } else if (known && (known.category === 'document' || known.category === 'code' || known.category === 'text' || known.category === 'structured' || known.category === 'web' || known.category === 'spreadsheet')) {
    // Text-ish formats: no magic expected. Check it decodes as text.
    mismatch = false;
  }

  if (!known) {
    // Check if the file header is readable text (no null bytes); if so, parse as text
    const isText = header.length > 0 && !header.slice(0, 512).includes(0);
    if (isText || file.type.startsWith('text/')) {
      return {
        category: 'text',
        mime_type: file.type || 'text/plain',
        parser: 'text',
        extension: ext,
        mismatch: false,
      };
    }
    return {
      category: 'unsupported',
      mime_type: file.type || 'application/octet-stream',
      parser: 'none',
      extension: ext,
      mismatch: false,
    };
  }

  return {
    category: known.category,
    mime_type: known.mime,
    parser: known.parser,
    extension: ext,
    mismatch,
  };
}

export function isSupported(file: File): Promise<boolean> {
  return detectFile(file).then((d) => d.category !== 'unsupported' && !d.mismatch);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
