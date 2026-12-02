import type { ExtractedDoc, ExtractResult } from '../parser_types';
import { normalizeText } from '../normalizer';

// ---------- PDF ----------
// Uses pdfjs-dist to extract page-by-page text.
export async function parsePdf(
  file: File,
  onProgress?: (pct: number) => void
): Promise<ExtractResult> {
  const pdfjs = await import('pdfjs-dist');
  // Vite worker via URL
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const data = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data }).promise;
  const docs: ExtractedDoc[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const text = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) {
      docs.push({
        content: normalizeText(text),
        page_number: p,
        section: `Page ${p}`,
        metadata: { is_scanned: false },
      });
    } else {
      docs.push({
        content: `[Page ${p} contains no extractable text - likely a scanned image]`,
        page_number: p,
        section: `Page ${p}`,
        metadata: { is_scanned: true },
      });
    }
    onProgress?.(Math.round((p / pdf.numPages) * 100));
  }

  return {
    docs,
    doc_metadata: { page_count: pdf.numPages, title: (pdf as { meta?: unknown }).meta ?? undefined },
  };
}

