// Parser framework: every parser returns ExtractedDoc[] in a common schema.
// A single file may yield multiple docs (e.g. CSV rows grouped, Excel sheets).

export interface ExtractedDoc {
  content: string;
  page_number?: number | null;
  row_number?: number | null;
  sheet_name?: string | null;
  section?: string | null;
  json_path?: string | null;
  metadata?: Record<string, unknown>;
}

export interface ExtractResult {
  docs: ExtractedDoc[];
  doc_metadata: Record<string, unknown>;
  /** Tabular payloads for the structured store (CSV/Excel). */
  structured_rows?: Record<string, string>[];
  structured_columns?: string[];
}

export interface ParseContext {
  chunkSize: number;
  chunkOverlap: number;
}

export type ParseProgress = (pct: number, label: string) => void;
