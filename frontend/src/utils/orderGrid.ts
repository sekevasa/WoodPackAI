/**
 * Shared utility functions and types for the spreadsheet-style inventory order grid.
 */

// ── Types ──────────────────────────────────────────────────────────────────

export interface ColumnDef {
  key: string;
  aliases: string[];   // case-insensitive header aliases for CSV/paste detection
  required: boolean;
}

export interface OrderRow {
  _id: string;
  wood_code: string;
  length_mm: string;
  width_mm: string;
  thickness_mm: string;
  ht_nt: 'HT' | 'NT';
  quantity: string;
  notes: string;
}

export interface ReconcileRow {
  item_id: string;
  mat_code: string;
  ordered_qty: number;
  ordered_cft: number;
  length_mm: number;
  width_mm: number;
  thickness_mm: number;
  ht_nt: string;
  received_qty: string;
}

export interface Species {
  id: string;
  wood_code: string;
  common_name: string;
}

export interface OrderItemPayload {
  wood_code: string;
  length_mm: number;
  width_mm: number;
  thickness_mm: number;
  ht_nt: string;
  quantity: number;
  notes?: string;
}

export interface CreateOrderPayload {
  order_date: string;
  expected_delivery_date?: string;
  supplier_ref?: string;
  notes?: string;
  items: OrderItemPayload[];
}

export interface ReconcilePayload {
  items: { item_id: string; received_quantity: number }[];
  additional_items?: OrderItemPayload[];
}

export type RawRow = Record<string, string>;

// ── Column definitions ─────────────────────────────────────────────────────

export const ORDER_COLUMNS: ColumnDef[] = [
  { key: 'wood_code',    aliases: ['wood_code', 'species', 'wood code', 'species code'], required: true },
  { key: 'length_mm',   aliases: ['length_mm', 'length', 'l'],                          required: true },
  { key: 'width_mm',    aliases: ['width_mm', 'width', 'w'],                            required: true },
  { key: 'thickness_mm',aliases: ['thickness_mm', 'thickness', 't'],                    required: true },
  { key: 'ht_nt',       aliases: ['ht_nt', 'ht/nt', 'treatment', 'heat'],               required: false },
  { key: 'quantity',    aliases: ['quantity', 'qty', 'pcs', 'pieces'],                  required: true },
  { key: 'notes',       aliases: ['notes', 'note', 'remarks'],                          required: false },
];

// ── Pure utility functions ─────────────────────────────────────────────────

/** CFT = (L × W × T) / 1_728_000 × qty */
export function computeCft(
  length_mm: number,
  width_mm: number,
  thickness_mm: number,
  quantity: number,
): number {
  return (length_mm * width_mm * thickness_mm) / 1_728_000 * quantity;
}

// ── Unit conversion ────────────────────────────────────────────────────────

export type UnitMode = 'MM' | 'FT_IN';

/** Convert raw user input to MM based on unit mode. */
export function toMm(value: number, dim: 'length' | 'width' | 'thickness', mode: UnitMode): number {
  if (mode === 'MM') return value;
  // FT_IN: length in feet, width+thickness in inches
  if (dim === 'length') return value * 304.8;
  return value * 25.4;
}

/**
 * Auto-detect unit mode from the raw length value:
 * length < 25 → treat as feet (FT_IN), otherwise MM.
 */
export function detectUnitMode(lengthValue: number): UnitMode {
  return lengthValue > 0 && lengthValue < 25 ? 'FT_IN' : 'MM';
}

/**
 * Smart convert: auto-detects mode from length value and converts to MM.
 * Use when you have a raw user-entered length and want MM output.
 */
export function smartToMm(value: number, dim: 'length' | 'width' | 'thickness', lengthValue: number): number {
  const mode = detectUnitMode(lengthValue);
  return toMm(value, dim, mode);
}

/**
 * Returns a dual-unit display string for a stored MM dimension value.
 * e.g. "1200 mm / 3.94 ft" for length, "75 mm / 2.95 in" for width/thickness
 */
export function dualDim(value_mm: number, dim: 'length' | 'width' | 'thickness'): string {
  const converted = fromMm(value_mm, dim, 'FT_IN');
  const unit = dim === 'length' ? 'ft' : 'in';
  return `${value_mm} mm / ${converted.toFixed(2)} ${unit}`;
}

/** Convert MM back to display units (for showing stored values in FT_IN mode). */
export function fromMm(value_mm: number, dim: 'length' | 'width' | 'thickness', mode: UnitMode): number {
  if (mode === 'MM') return value_mm;
  if (dim === 'length') return value_mm / 304.8;
  return value_mm / 25.4;
}

/** Get placeholder text for a dimension input based on unit mode. */
export function dimPlaceholder(dim: 'length' | 'width' | 'thickness', mode: UnitMode): string {
  if (mode === 'MM') {
    return dim === 'length' ? 'e.g. 1200' : dim === 'width' ? 'e.g. 75' : 'e.g. 50';
  }
  return dim === 'length' ? 'e.g. 4' : dim === 'width' ? 'e.g. 3' : 'e.g. 2';
}

/** Get column header label for a dimension based on unit mode. */
export function dimLabel(dim: 'length' | 'width' | 'thickness', mode: UnitMode): string {
  if (mode === 'MM') {
    return dim === 'length' ? 'Length (mm)' : dim === 'width' ? 'Width (mm)' : 'Thick (mm)';
  }
  return dim === 'length' ? 'Length (ft)' : dim === 'width' ? 'Width (in)' : 'Thick (in)';
}

/** Build material code: {WOOD_CODE}-{L:04d}-{W:03d}-{T:03d}-{HT|NT} */
export function buildMatCode(
  wood_code: string,
  length_mm: number,
  width_mm: number,
  thickness_mm: number,
  ht_nt: string,
): string {
  const l = String(Math.round(length_mm)).padStart(4, '0');
  const w = String(Math.round(width_mm)).padStart(3, '0');
  const t = String(Math.round(thickness_mm)).padStart(3, '0');
  return `${wood_code}-${l}-${w}-${t}-${ht_nt}`;
}

/**
 * Parse tab-separated clipboard text (Excel/Google Sheets format) into raw rows.
 * Detects header row by matching against column aliases; falls back to positional mapping.
 */
export function parseClipboard(text: string, columns: ColumnDef[]): RawRow[] {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];

  const firstCells = lines[0].split('\t');
  const headerMap: Record<number, string> = {};
  let isHeader = false;

  firstCells.forEach((cell, i) => {
    const lower = cell.trim().toLowerCase();
    for (const col of columns) {
      if (col.aliases.includes(lower)) {
        headerMap[i] = col.key;
        isHeader = true;
        break;
      }
    }
  });

  const startLine = isHeader ? 1 : 0;

  if (!isHeader) {
    columns.forEach((col, i) => { headerMap[i] = col.key; });
  }

  const rows: RawRow[] = [];
  for (let i = startLine; i < lines.length; i++) {
    const cells = lines[i].split('\t');
    const row: RawRow = {};
    cells.forEach((cell, j) => {
      if (headerMap[j] !== undefined) {
        row[headerMap[j]] = cell.trim();
      }
    });
    // Skip rows where all mapped values are empty
    if (Object.values(row).some((v) => v !== '')) {
      rows.push(row);
    }
  }
  return rows;
}

/** Validate order rows; returns errors keyed as "{rowIdx}:{colKey}" */
export function validateRows(
  rows: OrderRow[],
  knownSpeciesCodes: Set<string>,
): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  rows.forEach((row, i) => {
    if (!row.wood_code) {
      errors[`${i}:wood_code`] = 'Species is required';
    } else if (!knownSpeciesCodes.has(row.wood_code)) {
      errors[`${i}:wood_code`] = `Unknown species: ${row.wood_code}`;
    }
    const l = parseFloat(row.length_mm);
    const w = parseFloat(row.width_mm);
    const t = parseFloat(row.thickness_mm);
    const q = parseInt(row.quantity, 10);
    if (!row.length_mm || isNaN(l) || l <= 0) errors[`${i}:length_mm`] = 'Must be > 0';
    if (!row.width_mm  || isNaN(w) || w <= 0) errors[`${i}:width_mm`]  = 'Must be > 0';
    if (!row.thickness_mm || isNaN(t) || t <= 0) errors[`${i}:thickness_mm`] = 'Must be > 0';
    if (!row.quantity || isNaN(q) || q <= 0 || !Number.isInteger(q))
      errors[`${i}:quantity`] = 'Must be a positive integer';
  });

  return { valid: Object.keys(errors).length === 0, errors };
}

/** Trigger a client-side CSV template download — no HTTP request. */
export function downloadTemplate(filename: string, headers: string[]): void {
  const csv = headers.join(',') + '\n';
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Compute the visible row window for virtual scroll. */
export function getVisibleRows(
  totalRows: number,
  scrollTop: number,
  rowHeight: number,
  containerHeight: number,
): { startIdx: number; endIdx: number; offsetY: number } {
  const OVERSCAN = 5;
  const startIdx = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const visibleCount = Math.ceil(containerHeight / rowHeight) + OVERSCAN * 2;
  const endIdx = Math.min(totalRows - 1, startIdx + visibleCount);
  const offsetY = startIdx * rowHeight;
  return { startIdx, endIdx, offsetY };
}

/** Convert a RawRow (from paste/upload) to an OrderRow with defaults. */
export function rawToOrderRow(raw: RawRow): OrderRow {
  const ht = (raw.ht_nt || 'NT').toUpperCase();
  return {
    _id: Math.random().toString(36).slice(2),
    wood_code:    raw.wood_code    || '',
    length_mm:    raw.length_mm    || '',
    width_mm:     raw.width_mm     || '',
    thickness_mm: raw.thickness_mm || '',
    ht_nt:        (ht === 'HT' ? 'HT' : 'NT') as 'HT' | 'NT',
    quantity:     raw.quantity     || '',
    notes:        raw.notes        || '',
  };
}

/** Create a blank OrderRow. */
export function emptyOrderRow(): OrderRow {
  return {
    _id: Math.random().toString(36).slice(2),
    wood_code: '', length_mm: '', width_mm: '', thickness_mm: '',
    ht_nt: 'NT', quantity: '', notes: '',
  };
}

/** True if every editable field is empty. */
export function isEmptyRow(row: OrderRow): boolean {
  return !row.wood_code && !row.length_mm && !row.width_mm &&
         !row.thickness_mm && !row.quantity;
}
