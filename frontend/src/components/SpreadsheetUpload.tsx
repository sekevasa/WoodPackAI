import React, { useRef, useState } from 'react';
import { ColumnDef, RawRow, parseClipboard } from '../utils/orderGrid';

interface SpreadsheetUploadProps {
  columns: ColumnDef[];
  onRows: (rows: RawRow[]) => void;
  label?: string;
}

export function SpreadsheetUpload({ columns, onRows, label = 'Upload CSV' }: SpreadsheetUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const text = ev.target?.result as string;
        if (!text) { setError('Could not read file'); return; }

        // Convert CSV to TSV for parseClipboard
        const tsv = text.split('\n').map((line) => {
          const cells: string[] = [];
          let cur = '';
          let inQ = false;
          for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') { inQ = !inQ; }
            else if (ch === ',' && !inQ) { cells.push(cur.trim()); cur = ''; }
            else { cur += ch; }
          }
          cells.push(cur.trim());
          return cells.join('\t');
        }).join('\n');

        const rows = parseClipboard(tsv, columns);
        if (rows.length === 0) {
          setError('No rows found — check column order: ' + columns.map((c) => c.key).join(', '));
          return;
        }
        onRows(rows);
      } catch {
        setError('Failed to parse file. Ensure it is a valid CSV.');
      }
    };

    reader.readAsText(file);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 4 }}>
      <label style={{
        display: 'inline-flex', alignItems: 'center', gap: 6,
        padding: '5px 12px', fontSize: 12, borderRadius: 6, cursor: 'pointer',
        background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db',
      }}>
        📂 {label}
        <input
          ref={inputRef}
          type="file"
          accept=".csv"
          style={{ display: 'none' }}
          onChange={handleFile}
        />
      </label>
      {error && (
        <div style={{ fontSize: 11, color: '#dc2626', maxWidth: 280 }}>{error}</div>
      )}
    </div>
  );
}
