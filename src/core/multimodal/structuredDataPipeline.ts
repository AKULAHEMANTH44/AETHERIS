import {
  MAX_TABLE_PREVIEW_ROWS,
  decodeXmlEntities,
  getExtension,
  readZipTextEntry,
  type ColumnSchema,
  type StructuredDataAnalysis,
} from './formats';

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseCellValue(raw: string): string | number | boolean | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'na' || trimmed.toLowerCase() === 'n/a') {
    return null;
  }
  if (trimmed.toLowerCase() === 'true') return true;
  if (trimmed.toLowerCase() === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isFinite(n)) return n;
  }
  return trimmed;
}

function buildNumericStats(values: number[]): NonNullable<ColumnSchema['numericStats']> {
  const sorted = [...values].sort((a, b) => a - b);
  const count = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / count;
  const mid = Math.floor(count / 2);
  const median = count % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / count;
  return {
    count,
    mean: Number(mean.toFixed(4)),
    median: Number(median.toFixed(4)),
    min: sorted[0],
    max: sorted[count - 1],
    stdDev: Number(Math.sqrt(variance).toFixed(4)),
  };
}

function analyzeRows(
  fileName: string,
  format: StructuredDataAnalysis['format'],
  columns: string[],
  rawRows: Array<Record<string, string | number | boolean | null>>,
  validationErrors: string[] = [],
  limitations: string[] = []
): StructuredDataAnalysis {
  const truncated = rawRows.length > MAX_TABLE_PREVIEW_ROWS;
  const rows = truncated ? rawRows.slice(0, MAX_TABLE_PREVIEW_ROWS) : rawRows;
  if (truncated) {
    limitations.push(`Preview/storage capped at ${MAX_TABLE_PREVIEW_ROWS} rows (file had ${rawRows.length} rows).`);
  }

  let missingCellCount = 0;
  const seenKeys = new Set<string>();
  let duplicateRowCount = 0;
  for (const row of rows) {
    const key = JSON.stringify(columns.map((c) => row[c] ?? null));
    if (seenKeys.has(key)) duplicateRowCount++;
    else seenKeys.add(key);
  }

  const schema: ColumnSchema[] = columns.map((name) => {
    const nums: number[] = [];
    let boolCount = 0;
    let strCount = 0;
    let missingCount = 0;
    const unique = new Set<string>();

    for (const row of rows) {
      const val = row[name];
      if (val === null || val === undefined || val === '') {
        missingCount++;
        missingCellCount++;
      } else {
        unique.add(String(val));
        if (typeof val === 'number' && Number.isFinite(val)) nums.push(val);
        else if (typeof val === 'boolean') boolCount++;
        else strCount++;
      }
    }

    const present = nums.length + boolCount + strCount;
    let inferredType: ColumnSchema['inferredType'] = 'empty';
    if (present === 0) inferredType = 'empty';
    else if (nums.length === present) inferredType = 'number';
    else if (boolCount === present) inferredType = 'boolean';
    else if (strCount === present) inferredType = 'string';
    else inferredType = 'mixed';

    return {
      name,
      inferredType,
      missingCount,
      uniqueCount: unique.size,
      numericStats: nums.length > 0 ? buildNumericStats(nums) : undefined,
    };
  });

  return {
    format,
    fileName,
    valid: validationErrors.length === 0,
    validationErrors,
    rowCount: rows.length,
    columnCount: columns.length,
    duplicateRowCount,
    missingCellCount,
    schema,
    columns,
    rows,
    truncated,
    limitations,
  };
}

function parseDelimitedText(
  fileName: string,
  text: string,
  delimiter: ',' | '\t',
  format: 'csv' | 'tsv'
): StructuredDataAnalysis {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return analyzeRows(fileName, format, [], [], ['Dataset is empty.']);
  }
  const columns = splitDelimitedLine(lines[0], delimiter).map((c, idx) => c || `column_${idx + 1}`);
  const validationErrors: string[] = [];
  const rows: Array<Record<string, string | number | boolean | null>> = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitDelimitedLine(lines[i], delimiter);
    if (cells.length !== columns.length) {
      validationErrors.push(`Row ${i + 1}: expected ${columns.length} column(s), found ${cells.length}.`);
    }
    const row: Record<string, string | number | boolean | null> = {};
    columns.forEach((col, cIdx) => {
      row[col] = cIdx < cells.length ? parseCellValue(cells[cIdx]) : null;
    });
    rows.push(row);
  }

  return analyzeRows(fileName, format, columns, rows, validationErrors);
}

function parseJsonDataset(fileName: string, text: string): StructuredDataAnalysis {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return analyzeRows(fileName, 'json', [], [], [
      `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`,
    ]);
  }

  let items: unknown[] = [];
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const firstArrayKey = Object.keys(obj).find((k) => Array.isArray(obj[k]));
    if (firstArrayKey) {
      items = obj[firstArrayKey] as unknown[];
    } else {
      items = [obj];
    }
  } else {
    return analyzeRows(fileName, 'json', ['value'], [{ value: String(parsed) }]);
  }

  const colSet = new Set<string>();
  const rows: Array<Record<string, string | number | boolean | null>> = [];
  for (const item of items) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const row: Record<string, string | number | boolean | null> = {};
      for (const [k, v] of Object.entries(rec)) {
        colSet.add(k);
        if (v === null || v === undefined) row[k] = null;
        else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') row[k] = v;
        else row[k] = JSON.stringify(v);
      }
      rows.push(row);
    } else {
      colSet.add('value');
      rows.push({ value: item === null || item === undefined ? null : String(item) });
    }
  }

  return analyzeRows(fileName, 'json', Array.from(colSet), rows);
}

async function parseXlsxBytes(fileName: string, bytes: Uint8Array): Promise<StructuredDataAnalysis> {
  const sharedStringsXml = await readZipTextEntry(bytes, 'xl/sharedStrings.xml');
  const sheetXml = await readZipTextEntry(bytes, 'xl/worksheets/sheet1.xml');
  if (!sheetXml) {
    return analyzeRows(
      fileName,
      'xlsx',
      [],
      [],
      ['Malformed XLSX or unsupported encryption: xl/worksheets/sheet1.xml not found.'],
      ['Macros and formula evaluation are intentionally disabled.']
    );
  }

  const sharedStrings: string[] = [];
  if (sharedStringsXml) {
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m: RegExpExecArray | null;
    while ((m = siRegex.exec(sharedStringsXml)) !== null) {
      const parts: string[] = [];
      const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tm: RegExpExecArray | null;
      while ((tm = tRegex.exec(m[1])) !== null) {
        parts.push(decodeXmlEntities(tm[1]));
      }
      sharedStrings.push(parts.join(''));
    }
  }

  const matrix: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rMatch: RegExpExecArray | null;
  while ((rMatch = rowRegex.exec(sheetXml)) !== null) {
    const cells: string[] = [];
    const cRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cMatch: RegExpExecArray | null;
    while ((cMatch = cRegex.exec(rMatch[1])) !== null) {
      const attrs = cMatch[1];
      const body = cMatch[2];
      const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
      const tAttr = attrs.match(/\bt="([^"]+)"/);
      if (!vMatch) {
        cells.push('');
        continue;
      }
      const rawVal = decodeXmlEntities(vMatch[1]);
      if (tAttr && tAttr[1] === 's') {
        cells.push(sharedStrings[Number(rawVal)] ?? rawVal);
      } else {
        cells.push(rawVal);
      }
    }
    if (cells.length > 0) matrix.push(cells);
  }

  if (matrix.length === 0) {
    return analyzeRows(fileName, 'xlsx', [], [], ['Worksheet sheet1 contains no readable rows.']);
  }

  const columns = matrix[0].map((c, idx) => c.trim() || `column_${idx + 1}`);
  const rows = matrix.slice(1).map((line) => {
    const row: Record<string, string | number | boolean | null> = {};
    columns.forEach((col, i) => {
      row[col] = i < line.length ? parseCellValue(line[i]) : null;
    });
    return row;
  });

  return analyzeRows(fileName, 'xlsx', columns, rows, [], [
    'Reads first worksheet (sheet1.xml) only. Macros and formulas are not executed.',
  ]);
}

export async function processStructuredDataBytes(
  fileName: string,
  bytes: Uint8Array
): Promise<StructuredDataAnalysis> {
  const ext = getExtension(fileName);
  if (ext === '.xlsx') {
    return parseXlsxBytes(fileName, bytes);
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (ext === '.json') return parseJsonDataset(fileName, text);
  if (ext === '.tsv') return parseDelimitedText(fileName, text, '\t', 'tsv');
  return parseDelimitedText(fileName, text, ',', 'csv');
}

export function filterAndSortRows(
  rows: Array<Record<string, string | number | boolean | null>>,
  options: {
    query?: string;
    sortColumn?: string;
    sortDir?: 'asc' | 'desc';
  }
): Array<Record<string, string | number | boolean | null>> {
  const q = (options.query ?? '').trim().toLowerCase();
  let filtered = q
    ? rows.filter((r) =>
        Object.values(r).some((v) => v !== null && String(v).toLowerCase().includes(q))
      )
    : [...rows];

  if (options.sortColumn) {
    const col = options.sortColumn;
    const dir = options.sortDir === 'desc' ? -1 : 1;
    filtered.sort((a, b) => {
      const av = a[col];
      const bv = b[col];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }
  return filtered;
}

export function exportDatasetToCsv(
  columns: string[],
  rows: Array<Record<string, string | number | boolean | null>>
): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    columns.map(esc).join(','),
    ...rows.map((r) => columns.map((c) => esc(r[c])).join(',')),
  ].join('\n');
}
