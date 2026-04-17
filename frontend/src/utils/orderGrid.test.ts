import {
  computeCft,
  buildMatCode,
  validateRows,
  isEmptyRow,
  emptyOrderRow,
  parseClipboard,
  downloadTemplate,
  getVisibleRows,
  ORDER_COLUMNS,
} from './orderGrid';

// ── computeCft ────────────────────────────────────────────────────────────────

describe('computeCft', () => {
  test('returns 0 for zero length', () => expect(computeCft(0, 100, 25, 10)).toBe(0));
  test('returns 0 for zero width',  () => expect(computeCft(1000, 0, 25, 10)).toBe(0));
  test('returns 0 for zero thickness', () => expect(computeCft(1000, 100, 0, 10)).toBe(0));
  test('returns 0 for zero quantity',  () => expect(computeCft(1000, 100, 25, 0)).toBe(0));

  test('formula: L*W*T*qty / 1_728_000', () => {
    const l = 2440, w = 1220, t = 18, qty = 10;
    expect(computeCft(l, w, t, qty)).toBeCloseTo((l * w * t * qty) / 1_728_000, 8);
  });

  test('is proportional to quantity', () => {
    const base = computeCft(1000, 100, 25, 1);
    expect(computeCft(1000, 100, 25, 5)).toBeCloseTo(base * 5, 8);
  });

  test('large values do not overflow', () => {
    expect(() => computeCft(99999, 99999, 9999, 9999)).not.toThrow();
  });
});

// ── buildMatCode ──────────────────────────────────────────────────────────────

describe('buildMatCode', () => {
  test('pads length to 4 digits', () => {
    expect(buildMatCode('TEAK', 120, 75, 50, 'NT')).toMatch(/TEAK-0120-/);
  });

  test('pads width to 3 digits', () => {
    expect(buildMatCode('TEAK', 1200, 75, 50, 'NT')).toMatch(/-075-/);
  });

  test('pads thickness to 3 digits', () => {
    expect(buildMatCode('TEAK', 1200, 75, 5, 'NT')).toMatch(/-005-NT/);
  });

  test('HT suffix is preserved', () => {
    expect(buildMatCode('PINE', 2440, 1220, 18, 'HT')).toBe('PINE-2440-1220-018-HT');
  });

  test('NT suffix is preserved', () => {
    expect(buildMatCode('PINE', 2440, 1220, 18, 'NT')).toBe('PINE-2440-1220-018-NT');
  });

  test('matches expected regex pattern', () => {
    const code = buildMatCode('TEAK', 1200, 75, 50, 'HT');
    expect(code).toMatch(/^[A-Z]+-\d{4}-\d{3}-\d{3}-(HT|NT)$/);
  });

  test('rounds float dimensions', () => {
    expect(buildMatCode('OAK', 1200.6, 75.4, 50.9, 'NT')).toBe('OAK-1201-075-051-NT');
  });
});

// ── isEmptyRow ────────────────────────────────────────────────────────────────

describe('isEmptyRow', () => {
  test('blank emptyOrderRow is empty', () => expect(isEmptyRow(emptyOrderRow())).toBe(true));
  test('row with wood_code is not empty', () => expect(isEmptyRow({ ...emptyOrderRow(), wood_code: 'TEAK' })).toBe(false));
  test('row with quantity is not empty',  () => expect(isEmptyRow({ ...emptyOrderRow(), quantity: '5' })).toBe(false));
  test('row with length is not empty',    () => expect(isEmptyRow({ ...emptyOrderRow(), length_mm: '1200' })).toBe(false));
});

// ── validateRows ──────────────────────────────────────────────────────────────

describe('validateRows', () => {
  const SPECIES = new Set(['TEAK', 'PINE', 'OAK']);

  const validRow = () => ({
    ...emptyOrderRow(),
    wood_code: 'TEAK',
    length_mm: '2440',
    width_mm: '1220',
    thickness_mm: '18',
    ht_nt: 'HT' as const,
    quantity: '10',
  });

  test('valid row passes with no errors', () => {
    const { valid, errors } = validateRows([validRow()], SPECIES);
    expect(valid).toBe(true);
    expect(Object.keys(errors)).toHaveLength(0);
  });

  test('missing wood_code fails', () => {
    const { valid, errors } = validateRows([{ ...validRow(), wood_code: '' }], SPECIES);
    expect(valid).toBe(false);
    expect(errors['0:wood_code']).toBeTruthy();
  });

  test('unknown species fails', () => {
    const { valid, errors } = validateRows([{ ...validRow(), wood_code: 'UNKNOWN' }], SPECIES);
    expect(valid).toBe(false);
    expect(errors['0:wood_code']).toMatch(/Unknown species/);
  });

  test('zero quantity fails', () => {
    const { valid } = validateRows([{ ...validRow(), quantity: '0' }], SPECIES);
    expect(valid).toBe(false);
  });

  test('negative quantity fails', () => {
    const { valid } = validateRows([{ ...validRow(), quantity: '-1' }], SPECIES);
    expect(valid).toBe(false);
  });

  test('non-numeric quantity string fails', () => {
    const { valid } = validateRows([{ ...validRow(), quantity: 'abc' }], SPECIES);
    expect(valid).toBe(false);
  });

  test('non-numeric length fails', () => {
    const { valid, errors } = validateRows([{ ...validRow(), length_mm: 'abc' }], SPECIES);
    expect(valid).toBe(false);
    expect(errors['0:length_mm']).toBeTruthy();
  });

  test('zero dimension fails', () => {
    const { valid } = validateRows([{ ...validRow(), width_mm: '0' }], SPECIES);
    expect(valid).toBe(false);
  });

  test('multiple valid rows all pass', () => {
    const { valid } = validateRows([validRow(), validRow(), validRow()], SPECIES);
    expect(valid).toBe(true);
  });

  test('errors are keyed by row index and column', () => {
    const { errors } = validateRows([validRow(), { ...validRow(), wood_code: '' }], SPECIES);
    expect(errors['1:wood_code']).toBeTruthy();
    expect(errors['0:wood_code']).toBeUndefined();
  });
});

// ── parseClipboard ────────────────────────────────────────────────────────────

describe('parseClipboard', () => {
  test('returns empty array for empty input', () => {
    expect(parseClipboard('', ORDER_COLUMNS)).toHaveLength(0);
  });

  test('parses tab-separated data positionally', () => {
    const tsv = 'TEAK\t2440\t1220\t18\tHT\t10';
    const rows = parseClipboard(tsv, ORDER_COLUMNS);
    expect(rows).toHaveLength(1);
    expect(rows[0].wood_code).toBe('TEAK');
    expect(rows[0].quantity).toBe('10');
  });

  test('detects and skips header row', () => {
    const tsv = 'species\tlength_mm\twidth_mm\tthickness_mm\tht_nt\tquantity\nTEAK\t2440\t1220\t18\tHT\t10';
    const rows = parseClipboard(tsv, ORDER_COLUMNS);
    expect(rows).toHaveLength(1);
    expect(rows[0].wood_code).toBe('TEAK');
  });

  test('parses multiple rows', () => {
    const tsv = 'TEAK\t2440\t1220\t18\tHT\t10\nPINE\t1000\t100\t25\tNT\t5';
    const rows = parseClipboard(tsv, ORDER_COLUMNS);
    expect(rows).toHaveLength(2);
    expect(rows[1].wood_code).toBe('PINE');
  });

  test('skips empty lines', () => {
    const tsv = 'TEAK\t2440\t1220\t18\tHT\t10\n\n\nPINE\t1000\t100\t25\tNT\t5';
    const rows = parseClipboard(tsv, ORDER_COLUMNS);
    expect(rows).toHaveLength(2);
  });

  test('trims whitespace from cells', () => {
    const tsv = '  TEAK  \t  2440  \t1220\t18\tHT\t10';
    const rows = parseClipboard(tsv, ORDER_COLUMNS);
    expect(rows[0].wood_code).toBe('TEAK');
    expect(rows[0].length_mm).toBe('2440');
  });

  test('header alias matching is case-insensitive', () => {
    const tsv = 'Species\tLength\tWidth\tThickness\tHT/NT\tQty\nTEAK\t2440\t1220\t18\tHT\t10';
    const rows = parseClipboard(tsv, ORDER_COLUMNS);
    expect(rows).toHaveLength(1);
    expect(rows[0].wood_code).toBe('TEAK');
  });
});

// ── downloadTemplate ──────────────────────────────────────────────────────────

describe('downloadTemplate', () => {
  beforeEach(() => {
    const mockAnchor = { href: '', download: '', click: jest.fn(), style: {} } as any;
    jest.spyOn(document, 'createElement').mockReturnValue(mockAnchor);
    jest.spyOn(document.body, 'appendChild').mockReturnValue(mockAnchor);
    jest.spyOn(document.body, 'removeChild').mockReturnValue(mockAnchor);
    global.URL.createObjectURL = jest.fn(() => 'blob:mock');
    global.URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => jest.restoreAllMocks());

  test('does not throw', () => {
    expect(() => downloadTemplate('orders', ['wood_code', 'length_mm', 'quantity'])).not.toThrow();
  });

  test('triggers anchor click', () => {
    const mockAnchor = { href: '', download: '', click: jest.fn(), style: {} } as any;
    jest.spyOn(document, 'createElement').mockReturnValue(mockAnchor);
    downloadTemplate('orders', ['wood_code', 'length_mm']);
    expect(mockAnchor.click).toHaveBeenCalled();
  });

  test('sets download filename with .csv extension', () => {
    const mockAnchor = { href: '', download: '', click: jest.fn(), style: {} } as any;
    jest.spyOn(document, 'createElement').mockReturnValue(mockAnchor);
    downloadTemplate('my_template', ['col1', 'col2']);
    expect(mockAnchor.download).toBe('my_template.csv');
  });

  test('sets href to a blob URL', () => {
    const mockAnchor = { href: '', download: '', click: jest.fn(), style: {} } as any;
    jest.spyOn(document, 'createElement').mockReturnValue(mockAnchor);
    downloadTemplate('test', ['a', 'b', 'c']);
    expect(mockAnchor.href).toBe('blob:mock');
  });

  test('revokes object URL after click', () => {
    downloadTemplate('test', ['col1']);
    expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock');
  });
});

// ── getVisibleRows ────────────────────────────────────────────────────────────

describe('getVisibleRows', () => {
  const ROW_H = 32;
  const CONTAINER_H = 320; // 10 rows visible

  test('startIdx is 0 at top with overscan', () => {
    const { startIdx } = getVisibleRows(100, 0, ROW_H, CONTAINER_H);
    expect(startIdx).toBe(0); // clamped to 0
  });

  test('endIdx does not exceed totalRows - 1', () => {
    const { endIdx } = getVisibleRows(5, 0, ROW_H, CONTAINER_H);
    expect(endIdx).toBe(4);
  });

  test('offsetY equals startIdx * rowHeight', () => {
    const { startIdx, offsetY } = getVisibleRows(200, 500, ROW_H, CONTAINER_H);
    expect(offsetY).toBe(startIdx * ROW_H);
  });

  test('scrolling down increases startIdx', () => {
    const { startIdx: s1 } = getVisibleRows(200, 0, ROW_H, CONTAINER_H);
    const { startIdx: s2 } = getVisibleRows(200, 1000, ROW_H, CONTAINER_H);
    expect(s2).toBeGreaterThan(s1);
  });

  test('endIdx is always within bounds [0, totalRows-1]', () => {
    for (const scroll of [0, 100, 500, 9999]) {
      const { endIdx } = getVisibleRows(200, scroll, ROW_H, CONTAINER_H);
      expect(endIdx).toBeGreaterThanOrEqual(0);
      expect(endIdx).toBeLessThanOrEqual(199);
    }
  });

  test('window covers at least containerHeight / rowHeight rows (when enough rows exist)', () => {
    const { startIdx, endIdx } = getVisibleRows(200, 0, ROW_H, CONTAINER_H);
    expect(endIdx - startIdx + 1).toBeGreaterThanOrEqual(CONTAINER_H / ROW_H);
  });
});
