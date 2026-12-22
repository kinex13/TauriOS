import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { ruleRepository } from '../repositories/RuleRepository';
import { importBatchRepository, transactionRepository } from '../repositories/TransactionRepository';
import { ColumnMapping, ParsedStatementRow } from '../types/finance';
import { categorizationService } from './CategorizationService';

export interface RawStatementData {
  fileName: string;
  format: 'csv' | 'xlsx';
  headers: string[];
  rows: Record<string, string>[];
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function parseFlexibleDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Handle DD.MM.YYYY or DD/MM/YYYY with optional time
  const dmyMatch = trimmed.match(
    /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
  );
  if (dmyMatch) {
    const [, dd, mm, yyyy, hh = '12', min = '00', ss = '00'] = dmyMatch;
    const d = new Date(
      Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(min), Number(ss))
    );
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }

  // Handle YYYY-MM-DD
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }

  // Handle Excel serial date numbers
  const num = Number(trimmed);
  if (!Number.isNaN(num) && num > 20000 && num < 80000) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + num * 86400000).toISOString();
  }

  return null;
}

function parseFlexibleAmount(raw: string): number | null {
  const cleaned = raw
    .replace(/\s+/g, '')
    .replace(/[^\d.,+-]/g, '')
    .replace(/,(?=\d{1,2}$)/, '.')
    .replace(/,/g, '');
  if (!cleaned) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

class StatementImportService {
  async parseFile(file: File): Promise<RawStatementData> {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
      const text = await file.text();
      const parsed = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: true,
      });
      const headers = parsed.meta.fields ?? [];
      return {
        fileName: file.name,
        format: 'csv',
        headers,
        rows: parsed.data,
      };
    }

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: false,
    });
    const headers = jsonRows.length > 0 ? Object.keys(jsonRows[0]) : [];
    const normalizedRows = jsonRows.map((r) => {
      const out: Record<string, string> = {};
      for (const h of headers) {
        out[h] = String(r[h] ?? '');
      }
      return out;
    });

    return {
      fileName: file.name,
      format: 'xlsx',
      headers,
      rows: normalizedRows,
    };
  }

  guessMapping(headers: string[]): ColumnMapping {
    const find = (patterns: RegExp[]) =>
      headers.find((h) => patterns.some((p) => p.test(h.toLowerCase()))) ?? headers[0] ?? '';

    return {
      dateColumn: find([/date/, /дата/, /time/, /время/, /час/]),
      amountColumn: find([/amount/, /сумм/, /сума/, /value/, /итого/]),
      descriptionColumn: find([/desc/, /опис/, /назнач/, /признач/, /merchant/, /детал/, /комент/]),
      typeColumn: headers.find((h) => /type|тип|операц/i.test(h)),
    };
  }

  async buildPreview(
    raw: RawStatementData,
    mapping: ColumnMapping,
    accountId: string
  ): Promise<ParsedStatementRow[]> {
    const rules = await ruleRepository.findAllOrdered();
    const preliminary: ParsedStatementRow[] = [];

    for (let i = 0; i < raw.rows.length; i++) {
      const row = raw.rows[i];
      const dateRaw = row[mapping.dateColumn] ?? '';
      const amountRaw = row[mapping.amountColumn] ?? '';
      const descRaw = (row[mapping.descriptionColumn] ?? '').trim();
      const typeRaw = mapping.typeColumn ? (row[mapping.typeColumn] ?? '').toLowerCase() : '';

      const occurredAt = parseFlexibleDate(dateRaw);
      const amountVal = parseFlexibleAmount(amountRaw);

      if (!occurredAt || amountVal === null || amountVal === 0) {
        preliminary.push({
          rowIndex: i + 1,
          occurredAt: occurredAt ?? new Date().toISOString(),
          amount: Math.abs(amountVal ?? 0),
          type: 'expense',
          description: descRaw,
          categoryId: null,
          importHash: '',
          isDuplicate: false,
          rawError: !occurredAt ? 'Некорректная дата' : 'Некорректная сумма',
        });
        continue;
      }

      let type: 'income' | 'expense' = amountVal < 0 ? 'expense' : 'income';
      if (typeRaw) {
        if (/расход|витрат|debit|out|expense|списание/.test(typeRaw)) type = 'expense';
        else if (/доход|надходж|credit|in|income|зачисление/.test(typeRaw)) type = 'income';
      }

      const absAmount = Math.abs(amountVal);
      const dateDay = occurredAt.slice(0, 10);
      const normalizedDesc = descRaw.toLowerCase().replace(/\s+/g, ' ');
      const hashInput = `${accountId}|${dateDay}|${absAmount.toFixed(2)}|${normalizedDesc}`;
      const importHash = await sha256Hex(hashInput);
      const categoryId = categorizationService.matchCategory(descRaw, rules);

      preliminary.push({
        rowIndex: i + 1,
        occurredAt,
        amount: absAmount,
        type,
        description: descRaw || 'Банковская операция',
        categoryId,
        importHash,
        isDuplicate: false,
      });
    }

    const validHashes = preliminary.filter((p) => !p.rawError && p.importHash).map((p) => p.importHash);
    const existingHashes = await transactionRepository.findExistingImportHashes(validHashes, true);
    const seenInFile = new Set<string>();

    return preliminary.map((item) => {
      if (item.rawError) return item;
      const dup = existingHashes.has(item.importHash) || seenInFile.has(item.importHash);
      seenInFile.add(item.importHash);
      return { ...item, isDuplicate: dup };
    });
  }

  async commitImport(
    raw: RawStatementData,
    rows: ParsedStatementRow[],
    accountId: string,
    currency: string
  ): Promise<{ imported: number; skippedDuplicates: number; errors: number }> {
    const validToImport = rows.filter((r) => !r.rawError && !r.isDuplicate);
    const skippedDuplicates = rows.filter((r) => !r.rawError && r.isDuplicate).length;
    const errors = rows.filter((r) => Boolean(r.rawError)).length;

    const batch = await importBatchRepository.create({
      account_id: accountId,
      file_name: raw.fileName,
      file_format: raw.format,
      total_rows: rows.length,
      imported_rows: validToImport.length,
      skipped_duplicates: skippedDuplicates,
    });

    for (const row of validToImport) {
      await transactionRepository.create({
        account_id: accountId,
        category_id: row.categoryId,
        type: row.type,
        amount: row.amount,
        currency,
        occurred_at: row.occurredAt,
        description: row.description,
        import_hash: row.importHash,
        import_batch_id: batch.id,
        source: 'import',
        category_source: row.categoryId ? 'rule' : null,
      });
    }

    return {
      imported: validToImport.length,
      skippedDuplicates,
      errors,
    };
  }
}

export const statementImportService = new StatementImportService();
