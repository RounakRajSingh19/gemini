// Safe recursive ZIP extraction with bomb, depth, size and path-traversal protection.
import { unzipSync } from 'fflate';

export interface ExtractedEntry {
  path: string; // virtual path incl. archive prefixes, e.g. root.zip/Docs/report.pdf
  parentPath: string; // archive or folder that contained this entry
  file: File;
}

export interface ArchiveLimits {
  maxDepth: number; // nesting levels allowed
  maxFiles: number; // total extracted file cap
  maxExpandedBytes: number; // total uncompressed size cap
  maxFileBytes: number; // single-file cap
}

export const DEFAULT_ARCHIVE_LIMITS: ArchiveLimits = {
  maxDepth: 5,
  maxFiles: 5000,
  maxExpandedBytes: 1024 * 1024 * 1024, // 1 GB expanded
  maxFileBytes: 200 * 1024 * 1024, // 200 MB per file
};

export interface ArchiveExtractResult {
  entries: ExtractedEntry[];
  logs: string[];
  errors: { path: string; error: string }[];
  totalBytes: number;
}

const isZipName = (name: string) => name.toLowerCase().endsWith('.zip');

function safeJoin(base: string, name: string): string | null {
  // Normalize and block path traversal outside the extraction root
  const parts: string[] = [];
  for (const seg of name.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return null; // traversal attempt
    if (seg.includes('\\') || seg.includes(':') || /^[\w-]/.test(seg) === false && seg !== '..') {
      // allow unicode names but reject control characters
    }
    if (/[\u0000-\u001f]/.test(seg)) return null;
    parts.push(seg);
  }
  if (!parts.length) return null;
  // Reject absolute paths
  if (/^[a-zA-Z]:/.test(name) || name.startsWith('/')) return null;
  return [...base.split('/').filter(Boolean), ...parts].join('/');
}

/**
 * Recursively extract ZIP archives (nested zips included) into in-memory entries.
 * Uses fflate's synchronous unzip; entries become File objects with a virtual path.
 */
export async function extractArchive(
  file: File,
  limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS,
  onProgress?: (pct: number, label: string) => void
): Promise<ArchiveExtractResult> {
  const entries: ExtractedEntry[] = [];
  const logs: string[] = [];
  const errors: { path: string; error: string }[] = [];
  let totalBytes = 0;

  // Queue of {file, virtualDir, depth}
  const queue: { file: File; dir: string; depth: number }[] = [
    { file, dir: '', depth: 0 },
  ];

  while (queue.length) {
    const job = queue.shift()!;
    const { file: zipFile, dir, depth } = job;

    if (depth > limits.maxDepth) {
      errors.push({ path: zipFile.name, error: `Archive nesting exceeds max depth ${limits.maxDepth}` });
      continue;
    }
    if (entries.length >= limits.maxFiles) {
      errors.push({ path: zipFile.name, error: 'Maximum extracted file count reached' });
      break;
    }

    onProgress?.(Math.min(95, (entries.length / Math.max(1, limits.maxFiles)) * 100), `Extracting ${zipFile.name}`);
    logs.push(`Extracting ${dir || zipFile.name} (depth ${depth})`);

    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(new Uint8Array(await zipFile.arrayBuffer()));
    } catch (e) {
      errors.push({ path: zipFile.name, error: `Corrupted or unreadable archive: ${(e as Error).message}` });
      continue;
    }

    for (const [name, data] of Object.entries(files)) {
      if (entries.length >= limits.maxFiles) {
        errors.push({ path: name, error: 'Maximum extracted file count reached' });
        break;
      }
      if (name.endsWith('/')) continue; // directory entry

      const safePath = safeJoin(dir || zipFile.name.replace(/\.zip$/i, ''), name);
      if (!safePath) {
        errors.push({ path: name, error: 'Blocked unsafe path (traversal attempt)' });
        continue;
      }

      if (data.byteLength > limits.maxFileBytes) {
        errors.push({ path: safePath, error: `File exceeds max size (${(limits.maxFileBytes / 1048576).toFixed(0)} MB)` });
        continue;
      }
      totalBytes += data.byteLength;
      if (totalBytes > limits.maxExpandedBytes) {
        errors.push({ path: safePath, error: 'Expanded archive size limit exceeded' });
        break;
      }

      // Re-wrap as File preserving the inner name
      const innerName = safePath.split('/').pop() ?? name;
      const entry = new File([data.slice().buffer as ArrayBuffer], innerName, {
        lastModified: Date.now(),
      });

      if (isZipName(innerName) && depth + 1 <= limits.maxDepth) {
        logs.push(`Nested archive discovered: ${safePath} (depth ${depth + 1})`);
        queue.push({ file: entry, dir: safePath.replace(/\.zip$/i, ''), depth: depth + 1 });
      } else if (isZipName(innerName)) {
        errors.push({ path: safePath, error: 'Archive nesting exceeds max depth' });
      } else {
        entries.push({ path: safePath, parentPath: dir || zipFile.name, file: entry });
      }
    }
  }

  onProgress?.(100, 'Extraction complete');
  return { entries, logs, errors, totalBytes };
}
