import path from "node:path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import type { CellValue, SheetMeta } from "@sheetagent/shared";
import { HttpError } from "../lib/errors";

export interface ParsedSheet {
  name: string;
  columns: string[];
  rows: CellValue[][];
  /** Optional parallel map of formula strings indexed by `${rowIndex}:${colIndex}` (0-based data rows). */
  formulas?: Record<string, string>;
}

export interface ParsedWorkbook {
  sheets: ParsedSheet[];
  warnings: string[];
  format: "xlsx" | "csv";
}

const VBA_MARKER = Buffer.from("vbaProject.bin", "utf8");
const CHART_MARKER = Buffer.from("xl/charts/", "utf8");
const PIVOT_MARKER = Buffer.from("xl/pivotTables/", "utf8");

export function getAllowedExtension(filename: string): ".xlsx" | ".csv" {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".xlsx" || ext === ".csv") {
    return ext;
  }
  if (ext === ".xlsm" || ext === ".xlsb") {
    throw new HttpError(
      400,
      "Macro-enabled Excel files are not allowed. Upload a .xlsx or .csv file.",
      "INVALID_FILE_TYPE"
    );
  }
  throw new HttpError(
    400,
    "Only .xlsx and .csv files are accepted.",
    "INVALID_FILE_TYPE"
  );
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName).replace(/[^\w.\- ()]/g, "_").trim();
  return base || "untitled.xlsx";
}

function normalizeCellValue(raw: ExcelJS.CellValue): CellValue {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
    return raw;
  }
  if (raw instanceof Date) {
    return raw.toISOString();
  }
  if (typeof raw === "object") {
    if ("formula" in raw || "sharedFormula" in raw) {
      const result = raw.result;
      if (result === null || result === undefined) {
        return raw.formula ? `=${raw.formula}` : null;
      }
      if (
        typeof result === "string" ||
        typeof result === "number" ||
        typeof result === "boolean"
      ) {
        return result;
      }
      if (result instanceof Date) {
        return result.toISOString();
      }
      if (typeof result === "object" && "error" in result) {
        return String(result.error);
      }
      return String(result);
    }
    if ("richText" in raw && Array.isArray(raw.richText)) {
      return raw.richText.map((part) => part.text).join("");
    }
    if ("text" in raw && typeof raw.text === "string") {
      return raw.text;
    }
    if ("error" in raw) {
      return String(raw.error);
    }
  }
  return String(raw);
}

function normalizeColumns(headerRow: CellValue[], minWidth: number): string[] {
  const width = Math.max(headerRow.length, minWidth);
  const used = new Set<string>();
  const columns: string[] = [];

  for (let i = 0; i < width; i += 1) {
    const raw = headerRow[i];
    let name =
      raw === null || raw === undefined || String(raw).trim() === ""
        ? `Column ${i + 1}`
        : String(raw).trim();

    if (used.has(name)) {
      let suffix = 2;
      while (used.has(`${name} (${suffix})`)) {
        suffix += 1;
      }
      name = `${name} (${suffix})`;
    }
    used.add(name);
    columns.push(name);
  }

  return columns;
}

export async function parseSpreadsheetBuffer(params: {
  buffer: Buffer;
  filename: string;
  maxRows: number;
  maxFileSizeBytes: number;
}): Promise<ParsedWorkbook> {
  const { buffer, filename, maxRows, maxFileSizeBytes } = params;

  if (buffer.length === 0) {
    throw new HttpError(400, "Uploaded file is empty.", "EMPTY_FILE");
  }
  if (buffer.length > maxFileSizeBytes) {
    const limitMb = Math.round(maxFileSizeBytes / (1024 * 1024));
    throw new HttpError(
      413,
      `File exceeds the ${limitMb} MB size limit.`,
      "FILE_TOO_LARGE"
    );
  }

  const ext = getAllowedExtension(filename);
  const warnings: string[] = [];

  if (ext === ".csv") {
    const text = buffer.toString("utf8");
    const parsed = Papa.parse<string[]>(text, {
      skipEmptyLines: "greedy",
    });

    if (parsed.errors.length > 0) {
      warnings.push(
        `CSV parsing reported ${parsed.errors.length} warning(s); preview shows best-effort data.`
      );
    }

    const matrix = parsed.data ?? [];
    if (matrix.length === 0) {
      return {
        format: "csv",
        warnings,
        sheets: [{ name: "Sheet1", columns: [], rows: [] }],
      };
    }

    const dataRowCount = Math.max(0, matrix.length - 1);
    if (dataRowCount > maxRows) {
      throw new HttpError(
        400,
        `CSV contains ${dataRowCount.toLocaleString()} rows, exceeding the ${maxRows.toLocaleString()} row limit.`,
        "TOO_MANY_ROWS"
      );
    }

    const headerValues: CellValue[] = matrix[0].map((v) => (v === "" ? null : v));
    const maxCols = matrix.reduce((acc, row) => Math.max(acc, row.length), headerValues.length);
    const columns = normalizeColumns(headerValues, maxCols);
    const rows: CellValue[][] = matrix.slice(1).map((row) => {
      const padded: CellValue[] = new Array(columns.length).fill(null);
      for (let i = 0; i < columns.length; i += 1) {
        const val = row[i];
        padded[i] = val === undefined || val === "" ? null : val;
      }
      return padded;
    });

    return {
      format: "csv",
      warnings,
      sheets: [{ name: "Sheet1", columns, rows }],
    };
  }

  // XLSX safety checks: inspect raw zip directory entries without executing anything.
  if (buffer.includes(VBA_MARKER)) {
    throw new HttpError(
      400,
      "This workbook contains macros (vbaProject.bin) and cannot be uploaded.",
      "MACROS_NOT_ALLOWED"
    );
  }
  if (buffer.includes(CHART_MARKER)) {
    warnings.push(
      "This workbook contains charts. Charts may be lost in edited versions, though your original file is always kept."
    );
  }
  if (buffer.includes(PIVOT_MARKER)) {
    warnings.push(
      "This workbook contains pivot tables. Pivot tables may be lost in edited versions, though your original file is always kept."
    );
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new HttpError(
      400,
      "Could not read the .xlsx file. Make sure it is a valid, unencrypted Excel workbook.",
      "INVALID_WORKBOOK"
    );
  }

  if (workbook.worksheets.length === 0) {
    throw new HttpError(400, "Workbook contains no sheets.", "EMPTY_WORKBOOK");
  }

  const sheets: ParsedSheet[] = [];

  for (const worksheet of workbook.worksheets) {
    const rawRows: CellValue[][] = [];
    const rawFormulas: Array<Record<number, string>> = [];
    let maxCols = 0;

    worksheet.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values;
      if (!Array.isArray(values)) {
        return;
      }
      // ExcelJS row.values is 1-indexed (index 0 is empty)
      const normalized: CellValue[] = [];
      const rowFormulaMap: Record<number, string> = {};
      for (let colIdx = 1; colIdx < values.length; colIdx += 1) {
        const rawCell = values[colIdx] as ExcelJS.CellValue;
        if (
          rawCell &&
          typeof rawCell === "object" &&
          "formula" in rawCell &&
          typeof rawCell.formula === "string" &&
          rawCell.formula.trim().length > 0
        ) {
          rowFormulaMap[colIdx - 1] = rawCell.formula.startsWith("=")
            ? rawCell.formula
            : `=${rawCell.formula}`;
        }
        normalized.push(normalizeCellValue(rawCell));
      }
      if (normalized.length > maxCols) {
        maxCols = normalized.length;
      }
      rawRows.push(normalized);
      rawFormulas.push(rowFormulaMap);
    });

    if (rawRows.length === 0) {
      sheets.push({ name: worksheet.name, columns: [], rows: [] });
      continue;
    }

    const dataRowCount = Math.max(0, rawRows.length - 1);
    if (dataRowCount > maxRows) {
      throw new HttpError(
        400,
        `Sheet "${worksheet.name}" contains ${dataRowCount.toLocaleString()} rows, exceeding the ${maxRows.toLocaleString()} row limit.`,
        "TOO_MANY_ROWS"
      );
    }

    const columns = normalizeColumns(rawRows[0], maxCols);
    const formulas: Record<string, string> = {};
    const rows: CellValue[][] = rawRows.slice(1).map((row, dataRowIndex) => {
      const padded: CellValue[] = new Array(columns.length).fill(null);
      const rowFormulaMap = rawFormulas[dataRowIndex + 1] ?? {};
      for (let i = 0; i < columns.length; i += 1) {
        padded[i] = row[i] ?? null;
        if (rowFormulaMap[i]) {
          formulas[`${dataRowIndex}:${i}`] = rowFormulaMap[i];
        }
      }
      return padded;
    });

    sheets.push({
      name: worksheet.name,
      columns,
      rows,
      ...(Object.keys(formulas).length > 0 ? { formulas } : {}),
    });
  }

  return {
    format: "xlsx",
    warnings,
    sheets,
  };
}

export function getSheetMeta(workbook: ParsedWorkbook): SheetMeta[] {
  return workbook.sheets.map((sheet) => ({
    name: sheet.name,
    rowCount: sheet.rows.length,
    columnCount: sheet.columns.length,
  }));
}

export async function createBlankWorkbookBuffer(params: {
  sheetName: string;
  columns: string[];
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(params.sheetName);
  sheet.addRow(params.columns);
  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
