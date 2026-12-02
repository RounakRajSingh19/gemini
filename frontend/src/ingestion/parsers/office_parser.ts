import type { ExtractedDoc, ExtractResult } from '../parser_types';
import { normalizeText } from '../normalizer';

// ---------- DOCX ----------
// DOCX is a zip of XML; uses fflate to unzip and parses document.xml.
export async function parseDocx(file: File): Promise<ExtractResult> {
  const { unzipSync, strFromU8 } = await import('fflate');
  const buf = new Uint8Array(await file.arrayBuffer());
  const files = unzipSync(buf, { filter: (f) => f.name === 'word/document.xml' });
  const docXml = files['word/document.xml'];
  if (!docXml) throw new Error('Not a valid DOCX (missing word/document.xml)');

  const xml = strFromU8(docXml);
  const dom = new DOMParser().parseFromString(xml, 'application/xml');
  const body = dom.getElementsByTagName('w:body')[0];
  if (!body) throw new Error('DOCX body not found');

  const docs: ExtractedDoc[] = [];
  let currentHeading = file.name;
  let buf2: string[] = [];

  const flush = () => {
    const text = buf2.join('\n').trim();
    if (text) docs.push({ content: normalizeText(text), section: currentHeading });
    buf2 = [];
  };

  for (const el of body.children) {
    const tag = el.tagName;
    if (tag === 'w:p') {
      const style = el.querySelector('pStyle')?.getAttribute('w:val') ?? '';
      const texts = Array.from(el.getElementsByTagName('w:t')).map((t) => t.textContent ?? '').join('');
      if (style.startsWith('Heading') || style.startsWith('heading')) {
        flush();
        currentHeading = texts || currentHeading;
        docs.push({ content: `# ${texts}`, section: texts, metadata: { heading: true, style } });
      } else if (texts.trim()) {
        buf2.push(texts);
      }
    } else if (tag === 'w:tbl') {
      // Extract table rows
      const rows: string[][] = [];
      for (const tr of Array.from(el.getElementsByTagName('w:tr'))) {
        const cells = Array.from(tr.getElementsByTagName('w:tc')).map((tc) =>
          Array.from(tc.getElementsByTagName('w:t')).map((t) => t.textContent ?? '').join('').trim()
        );
        rows.push(cells);
      }
      if (rows.length) {
        const tableText = rows.map((r) => r.join(' | ')).join('\n');
        docs.push({ content: `Table:\n${tableText}`, section: currentHeading, metadata: { is_table: true, rows: rows.length } });
      }
    }
  }
  flush();

  if (!docs.length) docs.push({ content: '[Empty DOCX document]', section: file.name });
  return { docs, doc_metadata: { paragraph_count: docs.length } };
}


// ---------- PPTX ----------
export async function parsePptx(file: File): Promise<ExtractResult> {
  const { unzipSync, strFromU8 } = await import('fflate');
  const buf = new Uint8Array(await file.arrayBuffer());
  const files = unzipSync(buf);
  const slideNames = Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort();

  const docs: ExtractedDoc[] = [];
  for (const name of slideNames) {
    const slideNum = parseInt(name.match(/slide(\d+)/)?.[1] ?? '0', 10);
    const xml = strFromU8(files[name]);
    const dom = new DOMParser().parseFromString(xml, 'application/xml');
    const texts = Array.from(dom.getElementsByTagName('a:t')).map((t) => t.textContent ?? '').filter(Boolean);
    const notesName = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    let notes = '';
    if (files[notesName]) {
      const notesDom = new DOMParser().parseFromString(strFromU8(files[notesName]), 'application/xml');
      notes = Array.from(notesDom.getElementsByTagName('a:t')).map((t) => t.textContent ?? '').join(' ').trim();
    }
    docs.push({
      content: `Slide ${slideNum} of ${file.name}:\n${texts.join('\n')}${notes ? `\n\nSpeaker notes: ${notes}` : ''}`,
      page_number: slideNum,
      section: `Slide ${slideNum}`,
      metadata: { has_notes: !!notes },
    });
  }

  return { docs, doc_metadata: { slide_count: docs.length } };
}

// ---------- Excel (xlsx) ----------
// XLSX is a zip of XML. Parses shared strings + sheet XML.
export async function parseExcel(file: File): Promise<ExtractResult> {
  const { unzipSync, strFromU8 } = await import('fflate');
  const buf = new Uint8Array(await file.arrayBuffer());
  const files = unzipSync(buf);

  // Shared strings
  const sharedStrings: string[] = [];
  if (files['xl/sharedStrings.xml']) {
    const sdom = new DOMParser().parseFromString(strFromU8(files['xl/sharedStrings.xml']), 'application/xml');
    Array.from(sdom.getElementsByTagName('si')).forEach((si) => {
      sharedStrings.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent ?? '').join(''));
    });
  }

  // Workbook -> sheet names in order
  const wbDom = new DOMParser().parseFromString(strFromU8(files['xl/workbook.xml']), 'application/xml');
  const sheets = Array.from(wbDom.getElementsByTagName('sheet')).map((s, i) => ({
    name: s.getAttribute('name') ?? `Sheet${i + 1}`,
    rid: s.getAttribute('r:id') ?? '',
    id: i + 1,
  }));

  const docs: ExtractedDoc[] = [];
  const allStructuredRows: Record<string, string>[] = [];
  let firstSheetColumns: string[] = [];

  for (const sheet of sheets) {
    const sheetFile = files[`xl/worksheets/sheet${sheet.id}.xml`];
    if (!sheetFile) continue;
    const dom = new DOMParser().parseFromString(strFromU8(sheetFile), 'application/xml');
    const rows = Array.from(dom.getElementsByTagName('row'));

    // Column letters from first row to establish headers
    const colLetter = (cellRef: string) => (cellRef.match(/([A-Z]+)/)?.[1] ?? '');
    let headers: string[] = [];
    const records: Record<string, string>[] = [];

    rows.forEach((row, rowIdx) => {
      const cells = Array.from(row.getElementsByTagName('c'));
      const record: Record<string, string> = {};
      cells.forEach((cell) => {
        const ref = cell.getAttribute('r') ?? '';
        const colIdx = colLetter(ref);
        const type = cell.getAttribute('t');
        let value = '';
        if (type === 's') {
          const v = cell.getElementsByTagName('v')[0]?.textContent;
          value = v != null ? sharedStrings[parseInt(v, 10)] ?? '' : '';
        } else if (type === 'inlineStr') {
          value = Array.from(cell.getElementsByTagName('t')).map((t) => t.textContent ?? '').join('');
        } else {
          value = cell.getElementsByTagName('v')[0]?.textContent ?? '';
        }
        const header = headers[letterToIndex(colIdx)] ?? colIdx;
        record[header] = value;
      });
      if (rowIdx === 0 && !headers.length) {
        headers = Object.keys(record);
        // First row values become headers if they are strings
        const vals = Object.values(record);
        if (vals.every((v) => isNaN(Number(v)))) headers = vals;
      } else if (Object.keys(record).length) {
        records.push(record);
      }
    });

    // Batch records
    const BATCH = 25;
    for (let i = 0; i < records.length; i += BATCH) {
      const slice = records.slice(i, i + BATCH);
      const lines = slice.map((r, j) => `Row ${i + j + 2}: ${JSON.stringify(r)}`);
      docs.push({
        content: `Excel ${file.name} - sheet "${sheet.name}" (headers: ${headers.join(', ')})\n${lines.join('\n')}`,
        sheet_name: sheet.name,
        row_number: i + 2,
        section: `${sheet.name} rows ${i + 2}-${i + slice.length + 1}`,
        metadata: { sheet: sheet.name, columns: headers, row_start: i + 2 },
      });
    }

    if (!records.length) {
      docs.push({
        content: `Excel ${file.name} - sheet "${sheet.name}" is empty or contains no data rows.`,
        sheet_name: sheet.name,
        section: sheet.name,
      });
    }

    // Keep the first data-bearing sheet as the structured registry entry
    if (!allStructuredRows.length && records.length && headers.length) {
      allStructuredRows.push(...records);
      firstSheetColumns = headers;
    }
  }

  return {
    docs,
    doc_metadata: { sheet_count: sheets.length, sheet_names: sheets.map((s) => s.name) },
    structured_rows: allStructuredRows,
    structured_columns: firstSheetColumns,
  };
}

function letterToIndex(letters: string): number {
  let idx = 0;
  for (const ch of letters) idx = idx * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, idx - 1);
}

