/**
 * @jest-environment node
 */
import { escapeCsvField, toCsv } from '@/services/backup/csv';

describe('escapeCsvField', () => {
  it('leaves plain values alone', () => {
    expect(escapeCsvField('Linear Algebra')).toBe('Linear Algebra');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(-5)).toBe('-5');
    expect(escapeCsvField(true)).toBe('true');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
    expect(escapeCsvField(Number.NaN)).toBe('');
  });

  it('quotes commas, quotes, line breaks and edge spaces', () => {
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('Dr. "Q", Smith')).toBe('"Dr. ""Q"", Smith"');
    expect(escapeCsvField('line 1\nline 2')).toBe('"line 1\nline 2"');
    expect(escapeCsvField('a\r\nb')).toBe('"a\r\nb"');
    expect(escapeCsvField(' padded ')).toBe('" padded "');
  });

  it('defuses spreadsheet formulas in text', () => {
    expect(escapeCsvField('=SUM(A1:A3)')).toBe("'=SUM(A1:A3)");
    expect(escapeCsvField('+1 555')).toBe("'+1 555");
    expect(escapeCsvField('-x')).toBe("'-x");
    expect(escapeCsvField('@cmd')).toBe("'@cmd");
    expect(escapeCsvField('=HYPERLINK("x", "y")')).toBe(`"'=HYPERLINK(""x"", ""y"")"`);
  });

  it('keeps unicode as is', () => {
    expect(escapeCsvField('λ ≥ 0 — ok')).toBe('λ ≥ 0 — ok');
  });
});

describe('toCsv', () => {
  it('writes a BOM, header row and CRLF rows', () => {
    const csv = toCsv(
      [
        { name: 'A, B', n: 1 },
        { name: 'C', n: null },
      ],
      [
        { header: 'Name', value: (r) => r.name },
        { header: 'Count', value: (r) => r.n },
      ],
    );
    expect(csv).toBe('﻿Name,Count\r\n"A, B",1\r\nC,\r\n');
  });
});
