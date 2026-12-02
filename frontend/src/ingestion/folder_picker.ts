// Utilities for picking and dropping entire folders (with subfolders) on Windows browsers.

export interface PickedFile {
  file: File;
  relativePath: string;
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: FileSystemEntryLike[]) => void, err?: (e: unknown) => void) => void;
  };
}

async function readAllDirectoryEntries(reader: NonNullable<FileSystemEntryLike['createReader']> extends () => infer R ? R : never): Promise<FileSystemEntryLike[]> {
  const all: FileSystemEntryLike[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    );
    if (!batch.length) break;
    all.push(...batch);
  }
  return all;
}

async function traverseEntry(entry: FileSystemEntryLike, prefix = ''): Promise<PickedFile[]> {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    return [{ file, relativePath: rel }];
  }
  if (entry.isDirectory && entry.createReader) {
    const dirPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const entries = await readAllDirectoryEntries(entry.createReader());
    const nested = await Promise.all(entries.map((e) => traverseEntry(e, dirPath)));
    return nested.flat();
  }
  return [];
}

/** Extract all files from a drag-and-drop event, recursively traversing dropped folders. */
export async function extractDroppedFiles(dataTransfer: DataTransfer): Promise<PickedFile[]> {
  const items = Array.from(dataTransfer.items ?? []);
  const entries = items
    .map((item) => item.webkitGetAsEntry?.() as unknown as FileSystemEntryLike | null)
    .filter((e): e is FileSystemEntryLike => e !== null && e !== undefined);

  if (entries.length > 0) {
    const nested = await Promise.all(entries.map((e) => traverseEntry(e)));
    return nested.flat();
  }

  return Array.from(dataTransfer.files ?? []).map((file) => ({
    file,
    relativePath: file.name,
  }));
}

async function readHandleRecursive(
  handle: FileSystemDirectoryHandle,
  prefix: string
): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  // @ts-expect-error File System Access API async iterator
  for await (const [name, entry] of handle.entries()) {
    const rel = `${prefix}/${name}`;
    if (entry.kind === 'file') {
      const file = await (entry as FileSystemFileHandle).getFile();
      out.push({ file, relativePath: rel });
    } else if (entry.kind === 'directory') {
      const sub = await readHandleRecursive(entry as FileSystemDirectoryHandle, rel);
      out.push(...sub);
    }
  }
  return out;
}

/**
 * Open a native folder picker using File System Access API (shows all folders cleanly on Windows)
 * or fall back to an <input webkitdirectory> element.
 */
export async function pickFolderFiles(fallbackInput: HTMLInputElement | null): Promise<PickedFile[] | null> {
  const win = window as Window & { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> };
  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const dirHandle = await win.showDirectoryPicker();
      return await readHandleRecursive(dirHandle, dirHandle.name);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return null;
      // Fall through to input fallback if blocked by iframe/permissions
    }
  }
  fallbackInput?.click();
  return null;
}
