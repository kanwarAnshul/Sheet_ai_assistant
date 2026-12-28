import path from "node:path";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import Papa from "papaparse";
import { PDFParse } from "pdf-parse";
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
  format: "xlsx" | "csv" | "document" | "image" | "video";
}

const VBA_MARKER = Buffer.from("vbaProject.bin", "utf8");
const CHART_MARKER = Buffer.from("xl/charts/", "utf8");
const PIVOT_MARKER = Buffer.from("xl/pivotTables/", "utf8");

export const SPREADSHEET_EXTENSIONS = [".xlsx", ".csv"] as const;
export const DOCUMENT_EXTENSIONS = [".pdf", ".docx", ".txt", ".md", ".json"] as const;
export const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".gif"] as const;
export const VIDEO_EXTENSIONS = [".mp4", ".mov", ".webm"] as const;

/** Videos are accepted up to 20 MB (prompt attachments); other types keep the configured limit. */
export const MAX_VIDEO_FILE_SIZE_BYTES = 20 * 1024 * 1024;

export type UploadExtension =
  | (typeof SPREADSHEET_EXTENSIONS)[number]
  | (typeof DOCUMENT_EXTENSIONS)[number]
  | (typeof IMAGE_EXTENSIONS)[number]
  | (typeof VIDEO_EXTENSIONS)[number];

const CONTENT_TYPES: Record<string, string> = {
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

export function getContentTypeForExtension(ext: string): string {
  return CONTENT_TYPES[ext.toLowerCase()] || "application/octet-stream";
}

export function getAllowedExtension(filename: string): UploadExtension {
  const ext = path.extname(filename).toLowerCase() as UploadExtension;
  if (
    (SPREADSHEET_EXTENSIONS as readonly string[]).includes(ext) ||
    (DOCUMENT_EXTENSIONS as readonly string[]).includes(ext) ||
    (IMAGE_EXTENSIONS as readonly string[]).includes(ext) ||
    (VIDEO_EXTENSIONS as readonly string[]).includes(ext)
  ) {
    return ext;
  }
  if (ext === (".xlsm" as UploadExtension) || ext === (".xlsb" as UploadExtension)) {
    throw new HttpError(
      400,
      "Macro-enabled Excel files are not allowed. Upload a .xlsx or .csv file.",
      "INVALID_FILE_TYPE"
    );
  }
  if (ext === (".xls" as UploadExtension) || ext === (".doc" as UploadExtension)) {
    throw new HttpError(
      400,
      "Legacy .xls/.doc files are not supported. Save and upload as .xlsx or .docx instead.",
      "INVALID_FILE_TYPE"
    );
  }
  throw new HttpError(
    400,
    "Unsupported file type. Accepted: Excel (.xlsx, .csv), documents (.pdf, .docx, .txt, .md, .json), images (.png, .jpg, .webp, .gif), videos (.mp4, .mov, .webm, up to 20 MB).",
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

const EXCEL_CELL_LIMIT = 32000;

function textToSheet(
  text: string,
  sheetName: string,
  maxRows: number,
  warnings: string[]
): ParsedSheet {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  // Drop a single trailing empty line produced by a final newline.
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();

  if (lines.length > maxRows) {
    throw new HttpError(
      400,
      `Document contains ${lines.length.toLocaleString()} lines, exceeding the ${maxRows.toLocaleString()} row limit.`,
      "TOO_MANY_ROWS"
    );
  }

  let truncated = 0;
  const rows: CellValue[][] = lines.map((line) => {
    if (line.length > EXCEL_CELL_LIMIT) {
      truncated += 1;
      return [line.slice(0, EXCEL_CELL_LIMIT)];
    }
    return [line];
  });
  if (truncated > 0) {
    warnings.push(
      `${truncated} line(s) exceeded the Excel cell size limit and were truncated for preview/agent use.`
    );
  }
  return { name: sheetName, columns: ["Text"], rows };
}

function jsonToSheet(text: string, maxRows: number, warnings: string[]): ParsedSheet {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    warnings.push("File has a .json extension but is not valid JSON; treating it as plain text.");
    return textToSheet(text, "Text", maxRows, warnings);
  }

  if (Array.isArray(data) && data.length > 0) {
    if (data.length > maxRows) {
      throw new HttpError(
        400,
        `JSON array contains ${data.length.toLocaleString()} items, exceeding the ${maxRows.toLocaleString()} row limit.`,
        "TOO_MANY_ROWS"
      );
    }
    if (data.every((v) => v !== null && typeof v !== "object")) {
      return { name: "Data", columns: ["Value"], rows: data.map((v) => [v as CellValue]) };
    }
    const keys: string[] = [];
    for (const item of data) {
      if (item && typeof item === "object") {
        for (const k of Object.keys(item as Record<string, unknown>)) {
          if (!keys.includes(k)) keys.push(k);
        }
      }
    }
    if (keys.length > 0) {
      const rows = data.map((item) =>
        keys.map((k) => {
          const v = (item as Record<string, unknown> | null)?.[k];
          if (v === null || v === undefined) return null;
          return typeof v === "object" ? JSON.stringify(v) : (v as CellValue);
        })
      );
      return { name: "Data", columns: keys, rows };
    }
  }

  return textToSheet(JSON.stringify(data, null, 2), "Data", maxRows, warnings);
}

async function pdfToText(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.text || "";
  } catch (err) {
    throw new HttpError(
      400,
      `Could not read the PDF file. ${err instanceof Error ? err.message.slice(0, 160) : ""}`.trim(),
      "INVALID_PDF"
    );
  } finally {
    await parser.destroy().catch(() => {});
  }
}

function imageDimensions(buffer: Buffer, ext: string): { width?: number; height?: number } {
  try {
    if (ext === ".png" && buffer.length >= 24) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (ext === ".gif" && buffer.length >= 10) {
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
    if (ext === ".jpg" || ext === ".jpeg") {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        const len = buffer.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
        offset += 2 + len;
      }
    }
  } catch {
    // dimensions are best-effort metadata only
  }
  return {};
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

  const ext = getAllowedExtension(filename);
  const isVideo = (VIDEO_EXTENSIONS as readonly string[]).includes(ext);
  const effectiveLimit = isVideo
    ? Math.max(maxFileSizeBytes, MAX_VIDEO_FILE_SIZE_BYTES)
    : maxFileSizeBytes;
  if (buffer.length > effectiveLimit) {
    const limitMb = Math.round(effectiveLimit / (1024 * 1024));
    throw new HttpError(
      413,
      `File exceeds the ${limitMb} MB size limit.`,
      "FILE_TOO_LARGE"
    );
  }

  const warnings: string[] = [];

  // Documents (PDF/DOCX/TXT/MD/JSON): extract text into a one-sheet workbook
  // so preview, export, and agent tasks work exactly like spreadsheets. The
  // original bytes stay stored untouched and downloadable.
  if ((DOCUMENT_EXTENSIONS as readonly string[]).includes(ext)) {
    let sheet: ParsedSheet;
    if (ext === ".pdf") {
      const text = await pdfToText(buffer);
      if (!text.trim()) {
        warnings.push(
          "No extractable text found in this PDF (it may be scanned images). The original PDF is stored and downloadable."
        );
      }
      sheet = textToSheet(text, "Text", maxRows, warnings);
    } else if (ext === ".docx") {
      let text: string;
      try {
        const result = await mammoth.extractRawText({ buffer });
        text = result.value || "";
      } catch {
        throw new HttpError(
          400,
          "Could not read the .docx file. Make sure it is a valid, unencrypted Word document.",
          "INVALID_DOCX"
        );
      }
      if (!text.trim()) {
        warnings.push("No extractable text found in this document.");
      }
      sheet = textToSheet(text, "Text", maxRows, warnings);
    } else if (ext === ".json") {
      sheet = jsonToSheet(buffer.toString("utf8"), maxRows, warnings);
    } else {
      sheet = textToSheet(buffer.toString("utf8"), "Text", maxRows, warnings);
    }
    return { format: "document", warnings, sheets: [sheet] };
  }

  // Images & videos: stored originals; the sheet carries file metadata (the
  // media itself stays downloadable from the workspace in original quality).
  const isImage = (IMAGE_EXTENSIONS as readonly string[]).includes(ext);
  if (isImage || isVideo) {
    const dims = isImage ? imageDimensions(buffer, ext) : {};
    warnings.push(
      isVideo
        ? "Video files are stored in original quality (up to 20 MB). Agent tasks can reference this video by name; download the original from the workspace."
        : "Image files are stored in original quality. Agent tasks can reference this image by name; download the original from the workspace."
    );
    return {
      format: isVideo ? "video" : "image",
      warnings,
      sheets: [
        {
          name: isVideo ? "Video" : "Image",
          columns: ["Property", "Value"],
          rows: [
            ["Name", filename],
            ["Type", getContentTypeForExtension(ext)],
            ["Size (bytes)", buffer.length],
            ...(dims.width !== undefined ? [["Width (px)", dims.width]] : []),
            ...(dims.height !== undefined ? [["Height (px)", dims.height]] : []),
          ],
        },
      ],
    };
  }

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
