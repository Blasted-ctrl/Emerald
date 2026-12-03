/**
 * RFC 4180 CSV that opens cleanly in Excel, Numbers, LibreOffice and Google
 * Sheets: UTF-8 with a byte-order mark, CRLF line endings, and fields quoted
 * when they contain a comma, quote, line break or edge whitespace.
 */
export type CsvValue = string | number | boolean | null | undefined;

/**
 * Text starting with = + - @ (or a tab/CR) is run as a formula by
 * spreadsheet apps. Such text cells get a leading apostrophe, which the apps
 * hide. Numbers are never touched, so -5 stays a number.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeCsvField(value: CsvValue): string {
  if (value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = value;
  if (FORMULA_START.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text) || text !== text.trim()) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv<T>(rows: readonly T[], columns: readonly { header: string; value: (row: T) => CsvValue }[]): string {
  const lines = [columns.map((c) => escapeCsvField(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => escapeCsvField(c.value(row))).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
