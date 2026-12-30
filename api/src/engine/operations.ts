import {
  sheetOperationSchema,
  type CellValue,
  type OperationResult,
  type SheetOperation,
} from "@sheetagent/shared";
import { HttpError } from "../lib/errors";
import {
  evaluateFormulaOnSheet,
  evaluateSheetFormulasInPlace,
  expandFormulaTemplate,
  isFormulaError,
} from "./formula";
import type { ParsedSheet, ParsedWorkbook } from "./import";

export function cloneWorkbook(workbook: ParsedWorkbook): ParsedWorkbook {
  return {
    format: workbook.format,
    warnings: [...workbook.warnings],
    sheets: workbook.sheets.map((sheet) => ({
      name: sheet.name,
      columns: [...sheet.columns],
      rows: sheet.rows.map((row) => [...row]),
      ...(sheet.formulas ? { formulas: { ...sheet.formulas } } : {}),
    })),
  };
}

function getSheetOrThrow(workbook: ParsedWorkbook, sheetName: string): ParsedSheet {
  const sheet = workbook.sheets.find((s) => s.name === sheetName);
  if (!sheet) {
    throw new HttpError(404, `Sheet "${sheetName}" not found.`, "SHEET_NOT_FOUND");
  }
  return sheet;
}

function getColIndexOrThrow(sheet: ParsedSheet, columnName: string): number {
  const idx = sheet.columns.indexOf(columnName);
  if (idx === -1) {
    throw new HttpError(
      400,
      `Column "${columnName}" not found on sheet "${sheet.name}".`,
      "COLUMN_NOT_FOUND"
    );
  }
  return idx;
}

function isBlank(val: CellValue): boolean {
  return val === null || val === undefined || (typeof val === "string" && val.trim() === "");
}

function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function parseFlexibleDate(val: CellValue): Date | null {
  if (val === null || val === undefined || typeof val === "boolean") return null;
  if (typeof val === "number") {
    // Handle Excel serial dates loosely if in realistic range (1970-2100)
    if (val > 25000 && val < 75000) {
      const ms = (val - 25569) * 86400 * 1000;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
  }

  const raw = String(val).trim();
  if (!raw) return null;

  // ISO-like YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(raw);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const d = new Date(Date.UTC(year, month - 1, day));
      if (d.getUTCMonth() === month - 1 && d.getUTCDate() === day) return d;
    }
    return null;
  }

  // DD/MM/YYYY or DD-MM-YYYY or MM/DD/YYYY (prefer DD/MM if first > 12)
  const slashMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(raw);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    let day = p1;
    let month = p2;
    if (p1 <= 12 && p2 > 12) {
      month = p1;
      day = p2;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const d = new Date(Date.UTC(year, month - 1, day));
      if (d.getUTCMonth() === month - 1 && d.getUTCDate() === day) return d;
    }
    return null;
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function formatDate(date: Date, fmt: "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY" | "ISO"): string {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  switch (fmt) {
    case "YYYY-MM-DD":
      return `${y}-${m}-${d}`;
    case "DD/MM/YYYY":
      return `${d}/${m}/${y}`;
    case "MM/DD/YYYY":
      return `${m}/${d}/${y}`;
    case "ISO":
      return date.toISOString();
  }
}

function toComparableNumber(val: CellValue): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Number(val.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function remapFormulasAfterColumnChange(
  sheet: ParsedSheet,
  colIndexMap: number[]
): void {
  if (!sheet.formulas) return;
  const next: Record<string, string> = {};
  for (const [key, formula] of Object.entries(sheet.formulas)) {
    const [rStr, cStr] = key.split(":");
    const oldCol = Number.parseInt(cStr, 10);
    const newCol = colIndexMap[oldCol];
    if (newCol !== undefined && newCol >= 0) {
      next[`${rStr}:${newCol}`] = formula;
    }
  }
  sheet.formulas = Object.keys(next).length > 0 ? next : undefined;
}

export function applyOperation(
  inputWorkbook: ParsedWorkbook,
  rawOperation: unknown
): { workbook: ParsedWorkbook; result: OperationResult } {
  const parsed = sheetOperationSchema.safeParse(rawOperation);
  if (!parsed.success) {
    throw new HttpError(
      400,
      "Invalid or unknown sheet operation.",
      "INVALID_OPERATION",
      parsed.error.flatten()
    );
  }

  const op: SheetOperation = parsed.data;
  const workbook = cloneWorkbook(inputWorkbook);
  const warnings: string[] = [];

  switch (op.op) {
    case "dedupe": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const keyIndices = op.keys.map((k) => getColIndexOrThrow(sheet, k));
      const beforeCount = sheet.rows.length;

      const makeKey = (row: CellValue[]) =>
        JSON.stringify(keyIndices.map((idx) => (row[idx] ?? null)));

      let keptRows: CellValue[][];
      if (op.keep === "first") {
        const seen = new Set<string>();
        keptRows = sheet.rows.filter((row) => {
          const key = makeKey(row);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      } else {
        const seen = new Set<string>();
        const reversed: CellValue[][] = [];
        for (let i = sheet.rows.length - 1; i >= 0; i -= 1) {
          const row = sheet.rows[i];
          const key = makeKey(row);
          if (seen.has(key)) continue;
          seen.add(key);
          reversed.push(row);
        }
        keptRows = reversed.reverse();
      }

      sheet.rows = keptRows;
      // Row indices changed; drop row-keyed formula cache to avoid stale mappings
      if (sheet.formulas) {
        sheet.formulas = undefined;
        warnings.push("Row order changed; existing formulas on this sheet were cleared to cached values.");
      }

      const removed = beforeCount - keptRows.length;
      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: removed,
          rowsChanged: removed,
          cellsChanged: 0,
          message: `Removed ${removed} duplicate row(s) using key column(s): ${op.keys.join(", ")} (kept ${op.keep}).`,
          warnings,
        },
      };
    }

    case "clean": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const indices = op.columns.map((c) => getColIndexOrThrow(sheet, c));
      let cellsChanged = 0;
      let rowsChanged = 0;
      let invalidDates = 0;

      for (const row of sheet.rows) {
        let rowDirty = false;
        for (const colIdx of indices) {
          const original = row[colIdx];
          if (isBlank(original)) {
            if (original !== null) {
              row[colIdx] = null;
              cellsChanged += 1;
              rowDirty = true;
            }
            continue;
          }

          let next: CellValue = original;
          if (op.trim && typeof next === "string") {
            next = next.trim().replace(/\s+/g, " ");
          }
          if (op.case && typeof next === "string") {
            if (op.case === "lower") next = next.toLowerCase();
            else if (op.case === "upper") next = next.toUpperCase();
            else if (op.case === "title") next = toTitleCase(next);
          }
          if (op.dateFormat) {
            const parsedDate = parseFlexibleDate(next);
            if (parsedDate) {
              next = formatDate(parsedDate, op.dateFormat);
            } else {
              invalidDates += 1;
            }
          }

          if (next !== original) {
            row[colIdx] = next;
            cellsChanged += 1;
            rowDirty = true;
          }
        }
        if (rowDirty) rowsChanged += 1;
      }

      if (invalidDates > 0) {
        warnings.push(`${invalidDates} value(s) could not be parsed as dates and were left unchanged.`);
      }

      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged,
          cellsChanged,
          message: `Cleaned ${cellsChanged} cell(s) across ${rowsChanged} row(s).`,
          warnings,
        },
      };
    }

    case "filter": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const colIdx = getColIndexOrThrow(sheet, op.column);
      const beforeCount = sheet.rows.length;
      const target = op.value ?? null;

      sheet.rows = sheet.rows.filter((row) => {
        const val = row[colIdx] ?? null;
        switch (op.operator) {
          case "is_blank":
            return isBlank(val);
          case "not_blank":
            return !isBlank(val);
          case "eq":
            return String(val ?? "").toLowerCase() === String(target ?? "").toLowerCase();
          case "neq":
            return String(val ?? "").toLowerCase() !== String(target ?? "").toLowerCase();
          case "contains":
            return (
              val !== null &&
              String(val).toLowerCase().includes(String(target ?? "").toLowerCase())
            );
          case "not_contains":
            return (
              val === null ||
              !String(val).toLowerCase().includes(String(target ?? "").toLowerCase())
            );
          case "gt": {
            const a = toComparableNumber(val);
            const b = toComparableNumber(target);
            return a !== null && b !== null ? a > b : false;
          }
          case "gte": {
            const a = toComparableNumber(val);
            const b = toComparableNumber(target);
            return a !== null && b !== null ? a >= b : false;
          }
          case "lt": {
            const a = toComparableNumber(val);
            const b = toComparableNumber(target);
            return a !== null && b !== null ? a < b : false;
          }
          case "lte": {
            const a = toComparableNumber(val);
            const b = toComparableNumber(target);
            return a !== null && b !== null ? a <= b : false;
          }
        }
      });

      if (sheet.formulas) {
        sheet.formulas = undefined;
        warnings.push("Rows were filtered; formulas on this sheet were kept as cached values.");
      }

      const removed = beforeCount - sheet.rows.length;
      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: removed,
          rowsChanged: removed,
          cellsChanged: 0,
          message: `Kept ${sheet.rows.length} row(s), removed ${removed} row(s).`,
          warnings,
        },
      };
    }

    case "sort": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const colIdx = getColIndexOrThrow(sheet, op.column);
      const factor = op.direction === "desc" ? -1 : 1;

      sheet.rows.sort((a, b) => {
        const av = a[colIdx] ?? null;
        const bv = b[colIdx] ?? null;
        const aBlank = isBlank(av);
        const bBlank = isBlank(bv);
        if (aBlank && bBlank) return 0;
        // Always push blanks to the bottom
        if (aBlank) return 1;
        if (bBlank) return -1;

        const an = toComparableNumber(av);
        const bn = toComparableNumber(bv);
        if (an !== null && bn !== null) {
          return (an - bn) * factor;
        }
        return String(av).localeCompare(String(bv)) * factor;
      });

      if (sheet.formulas) {
        sheet.formulas = undefined;
        warnings.push("Rows were sorted; formulas on this sheet were kept as cached values.");
      }

      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged: sheet.rows.length,
          cellsChanged: 0,
          message: `Sorted "${sheet.name}" by "${op.column}" (${op.direction}).`,
          warnings,
        },
      };
    }

    case "rename": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      let renamed = 0;
      for (const [from, to] of Object.entries(op.mappings)) {
        const idx = getColIndexOrThrow(sheet, from);
        if (sheet.columns.includes(to) && to !== from) {
          throw new HttpError(400, `Target column "${to}" already exists.`, "COLUMN_EXISTS");
        }
        sheet.columns[idx] = to;
        renamed += 1;
      }
      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged: 0,
          cellsChanged: renamed,
          message: `Renamed ${renamed} column(s).`,
          warnings,
        },
      };
    }

    case "reorder": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const seen = new Set<string>();
      const nextOrder: string[] = [];

      for (const col of op.order) {
        getColIndexOrThrow(sheet, col);
        if (!seen.has(col)) {
          seen.add(col);
          nextOrder.push(col);
        }
      }
      // Keep any unmentioned columns at the end so data is never silently lost
      for (const col of sheet.columns) {
        if (!seen.has(col)) {
          nextOrder.push(col);
        }
      }

      const oldToNew: number[] = new Array(sheet.columns.length).fill(-1);
      const newToOld: number[] = nextOrder.map((col, newIdx) => {
        const oldIdx = sheet.columns.indexOf(col);
        oldToNew[oldIdx] = newIdx;
        return oldIdx;
      });

      sheet.columns = nextOrder;
      sheet.rows = sheet.rows.map((row) => newToOld.map((oldIdx) => row[oldIdx] ?? null));
      remapFormulasAfterColumnChange(sheet, oldToNew);

      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged: 0,
          cellsChanged: 0,
          message: `Reordered columns on "${sheet.name}".`,
          warnings,
        },
      };
    }

    case "drop": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const toDrop = new Set(
        op.columns.map((c) => {
          getColIndexOrThrow(sheet, c);
          return c;
        })
      );

      const keepIndices: number[] = [];
      const oldToNew: number[] = new Array(sheet.columns.length).fill(-1);
      const nextCols: string[] = [];

      sheet.columns.forEach((col, oldIdx) => {
        if (!toDrop.has(col)) {
          oldToNew[oldIdx] = nextCols.length;
          nextCols.push(col);
          keepIndices.push(oldIdx);
        }
      });

      sheet.columns = nextCols;
      sheet.rows = sheet.rows.map((row) => keepIndices.map((idx) => row[idx] ?? null));
      remapFormulasAfterColumnChange(sheet, oldToNew);

      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged: sheet.rows.length,
          cellsChanged: toDrop.size * sheet.rows.length,
          message: `Dropped ${toDrop.size} column(s): ${op.columns.join(", ")}.`,
          warnings,
        },
      };
    }

    case "split": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const colIdx = getColIndexOrThrow(sheet, op.column);
      const startColIdx = sheet.columns.length;
      sheet.columns.push(...op.newColumns);

      let cellsChanged = 0;
      let rowsChanged = 0;

      for (const row of sheet.rows) {
        const raw = row[colIdx];
        const parts = raw === null || raw === undefined ? [] : String(raw).split(op.separator);
        let rowDirty = false;
        for (let i = 0; i < op.newColumns.length; i += 1) {
          const piece =
            i === op.newColumns.length - 1 && parts.length > op.newColumns.length
              ? parts.slice(i).join(op.separator).trim()
              : (parts[i]?.trim() ?? "");
          const val = piece === "" ? null : piece;
          row[startColIdx + i] = val;
          if (val !== null) {
            cellsChanged += 1;
            rowDirty = true;
          }
        }
        if (rowDirty) rowsChanged += 1;
      }

      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged,
          cellsChanged,
          message: `Split "${op.column}" into ${op.newColumns.join(", ")}.`,
          warnings,
        },
      };
    }

    case "merge": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const indices = op.columns.map((c) => getColIndexOrThrow(sheet, c));
      let targetIdx = sheet.columns.indexOf(op.newColumn);
      if (targetIdx === -1) {
        targetIdx = sheet.columns.length;
        sheet.columns.push(op.newColumn);
      }

      let cellsChanged = 0;
      let rowsChanged = 0;

      for (const row of sheet.rows) {
        const parts = indices
          .map((idx) => row[idx])
          .filter((v) => !isBlank(v))
          .map((v) => String(v).trim());
        const merged = parts.length > 0 ? parts.join(op.separator) : null;
        if (row[targetIdx] !== merged) {
          row[targetIdx] = merged;
          cellsChanged += 1;
          rowsChanged += 1;
        }
      }

      if (op.dropSource) {
        const dropSet = new Set(op.columns.filter((c) => c !== op.newColumn));
        const keepIndices: number[] = [];
        const oldToNew: number[] = new Array(sheet.columns.length).fill(-1);
        const nextCols: string[] = [];
        sheet.columns.forEach((col, oldIdx) => {
          if (!dropSet.has(col)) {
            oldToNew[oldIdx] = nextCols.length;
            nextCols.push(col);
            keepIndices.push(oldIdx);
          }
        });
        sheet.columns = nextCols;
        sheet.rows = sheet.rows.map((row) => keepIndices.map((idx) => row[idx] ?? null));
        remapFormulasAfterColumnChange(sheet, oldToNew);
      }

      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged,
          cellsChanged,
          message: `Merged ${op.columns.join(", ")} into "${op.newColumn}".`,
          warnings,
        },
      };
    }

    case "fill": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const colIdx = getColIndexOrThrow(sheet, op.column);
      let cellsChanged = 0;
      let rowsChanged = 0;

      if (op.mode === "constant") {
        const fillVal = op.value ?? null;
        for (const row of sheet.rows) {
          const cur = row[colIdx] ?? null;
          if (op.onlyBlanks && !isBlank(cur)) continue;
          if (cur !== fillVal) {
            row[colIdx] = fillVal;
            cellsChanged += 1;
            rowsChanged += 1;
          }
        }
      } else if (op.mode === "forward") {
        let lastSeen: CellValue = null;
        for (const row of sheet.rows) {
          const cur = row[colIdx] ?? null;
          if (!isBlank(cur)) {
            lastSeen = cur;
          } else if (lastSeen !== null) {
            row[colIdx] = lastSeen;
            cellsChanged += 1;
            rowsChanged += 1;
          }
        }
      } else if (op.mode === "backward") {
        let nextSeen: CellValue = null;
        for (let i = sheet.rows.length - 1; i >= 0; i -= 1) {
          const row = sheet.rows[i];
          const cur = row[colIdx] ?? null;
          if (!isBlank(cur)) {
            nextSeen = cur;
          } else if (nextSeen !== null) {
            row[colIdx] = nextSeen;
            cellsChanged += 1;
            rowsChanged += 1;
          }
        }
      }

      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged,
          cellsChanged,
          message: `Filled ${cellsChanged} cell(s) in "${op.column}" (${op.mode}).`,
          warnings,
        },
      };
    }

    case "add_formula": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      let colIdx = sheet.columns.indexOf(op.column);
      if (colIdx === -1) {
        colIdx = sheet.columns.length;
        sheet.columns.push(op.column);
        for (const row of sheet.rows) {
          row.push(null);
        }
      }

      sheet.formulas = sheet.formulas ?? {};
      let errorCount = 0;

      for (let r = 0; r < sheet.rows.length; r += 1) {
        let expanded: string;
        try {
          expanded = expandFormulaTemplate(op.template, sheet.columns, r);
        } catch (err) {
          throw new HttpError(
            400,
            err instanceof Error ? err.message : "Invalid formula template.",
            "INVALID_FORMULA"
          );
        }
        sheet.formulas[`${r}:${colIdx}`] = expanded;
        const evaluated = evaluateFormulaOnSheet(sheet, expanded, new Set([`${r}:${colIdx}`]));
        if (isFormulaError(evaluated)) errorCount += 1;
        sheet.rows[r][colIdx] = evaluated;
      }

      if (errorCount > 0) {
        warnings.push(`${errorCount} row(s) produced formula errors.`);
      }

      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged: sheet.rows.length,
          cellsChanged: sheet.rows.length,
          message: `Added formula column "${op.column}" (${sheet.rows.length} row(s) calculated).`,
          warnings,
        },
      };
    }

    case "lookup": {
      const targetSheet = getSheetOrThrow(workbook, op.sheet);
      const sourceSheet = getSheetOrThrow(workbook, op.sourceSheet);
      const targetKeyIdx = getColIndexOrThrow(targetSheet, op.key);
      const sourceKeyName = op.sourceKey ?? op.key;
      const sourceKeyIdx = getColIndexOrThrow(sourceSheet, sourceKeyName);
      const bringIndices = op.columnsToBring.map((c) => ({
        name: c,
        sourceIdx: getColIndexOrThrow(sourceSheet, c),
      }));

      const lookupMap = new Map<string, CellValue[]>();
      for (const row of sourceSheet.rows) {
        const keyVal = row[sourceKeyIdx];
        if (isBlank(keyVal)) continue;
        const normalizedKey = String(keyVal).trim().toLowerCase();
        if (!lookupMap.has(normalizedKey)) {
          lookupMap.set(normalizedKey, row);
        }
      }

      const targetIndices = bringIndices.map(({ name }) => {
        let idx = targetSheet.columns.indexOf(name);
        if (idx === -1) {
          idx = targetSheet.columns.length;
          targetSheet.columns.push(name);
        }
        return idx;
      });

      let matchedRows = 0;
      let unmatchedRows = 0;
      let cellsChanged = 0;

      for (const row of targetSheet.rows) {
        const keyVal = row[targetKeyIdx];
        const match = !isBlank(keyVal)
          ? lookupMap.get(String(keyVal).trim().toLowerCase())
          : undefined;

        if (match) {
          matchedRows += 1;
          bringIndices.forEach(({ sourceIdx }, i) => {
            const val = match[sourceIdx] ?? null;
            row[targetIndices[i]] = val;
            cellsChanged += 1;
          });
        } else {
          unmatchedRows += 1;
          targetIndices.forEach((tIdx) => {
            if (row[tIdx] === undefined) row[tIdx] = null;
          });
        }
      }

      if (unmatchedRows > 0) {
        warnings.push(`${unmatchedRows} row(s) had no match in "${sourceSheet.name}" and were left blank.`);
      }

      return {
        workbook,
        result: {
          op: op.op,
          sheet: targetSheet.name,
          rowsAdded: 0,
          rowsRemoved: 0,
          rowsChanged: matchedRows,
          cellsChanged,
          message: `Looked up ${bringIndices.length} column(s) from "${sourceSheet.name}" (${matchedRows} matched, ${unmatchedRows} unmatched).`,
          warnings,
        },
      };
    }

    case "group_summary": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      if (workbook.sheets.some((s) => s.name === op.newSheetName)) {
        throw new HttpError(
          400,
          `A sheet named "${op.newSheetName}" already exists.`,
          "SHEET_EXISTS"
        );
      }

      const groupIndices = op.groupColumns.map((c) => getColIndexOrThrow(sheet, c));
      const groups = new Map<string, { keys: CellValue[]; rows: CellValue[][] }>();

      for (const row of sheet.rows) {
        const keys = groupIndices.map((idx) => row[idx] ?? null);
        const mapKey = JSON.stringify(keys);
        const bucket = groups.get(mapKey);
        if (bucket) {
          bucket.rows.push(row);
        } else {
          groups.set(mapKey, { keys, rows: [row] });
        }
      }

      const measureMeta = op.measures.map((m) => {
        if (m.agg !== "count" && !m.column) {
          throw new HttpError(
            400,
            `Measure "${m.agg}" requires a column name.`,
            "VALIDATION_ERROR"
          );
        }
        const colIdx = m.column ? getColIndexOrThrow(sheet, m.column) : -1;
        const label = m.as ?? (m.column ? `${m.agg}_${m.column}` : "count");
        return { ...m, colIdx, label };
      });

      const summaryColumns = [...op.groupColumns, ...measureMeta.map((m) => m.label)];
      const summaryRows: CellValue[][] = [];

      for (const { keys, rows } of groups.values()) {
        const measureVals: CellValue[] = measureMeta.map((m) => {
          if (m.agg === "count") {
            return m.colIdx >= 0
              ? rows.filter((r) => !isBlank(r[m.colIdx])).length
              : rows.length;
          }
          const nums = rows
            .map((r) => toComparableNumber(r[m.colIdx]))
            .filter((n): n is number => n !== null);
          if (nums.length === 0) return null;
          if (m.agg === "sum") return nums.reduce((a, b) => a + b, 0);
          if (m.agg === "avg") return nums.reduce((a, b) => a + b, 0) / nums.length;
          if (m.agg === "min") return Math.min(...nums);
          return Math.max(...nums);
        });
        summaryRows.push([...keys, ...measureVals]);
      }

      workbook.sheets.push({
        name: op.newSheetName,
        columns: summaryColumns,
        rows: summaryRows,
      });

      return {
        workbook,
        result: {
          op: op.op,
          sheet: op.newSheetName,
          rowsAdded: summaryRows.length,
          rowsRemoved: 0,
          rowsChanged: summaryRows.length,
          cellsChanged: summaryRows.length * summaryColumns.length,
          message: `Created summary sheet "${op.newSheetName}" with ${summaryRows.length} group(s).`,
          warnings,
        },
      };
    }

    case "append_rows": {
      const sheet = getSheetOrThrow(workbook, op.sheet);
      const paddedRows = op.rows.map((row) =>
        sheet.columns.map((_c, idx) => row[idx] ?? null)
      );
      sheet.rows.push(...paddedRows);
      return {
        workbook,
        result: {
          op: op.op,
          sheet: sheet.name,
          rowsAdded: paddedRows.length,
          rowsRemoved: 0,
          rowsChanged: paddedRows.length,
          cellsChanged: paddedRows.length * sheet.columns.length,
          message: `Appended ${paddedRows.length} row(s) to sheet "${sheet.name}" (now ${sheet.rows.length} row(s)).`,
          warnings,
        },
      };
    }

    case "create_sheet": {
      if (workbook.sheets.some((s) => s.name === op.name)) {
        throw new HttpError(400, `A sheet named "${op.name}" already exists.`, "SHEET_EXISTS");
      }
      const paddedRows = op.rows.map((row) =>
        op.columns.map((_c, idx) => row[idx] ?? null)
      );
      workbook.sheets.push({
        name: op.name,
        columns: [...op.columns],
        rows: paddedRows,
      });
      return {
        workbook,
        result: {
          op: op.op,
          sheet: op.name,
          rowsAdded: paddedRows.length,
          rowsRemoved: 0,
          rowsChanged: paddedRows.length,
          cellsChanged: paddedRows.length * op.columns.length,
          message: `Created sheet "${op.name}" with ${op.columns.length} column(s) and ${paddedRows.length} row(s).`,
          warnings,
        },
      };
    }
  }
}

export interface SheetValidationSummary {
  sheet: string;
  rowCount: number;
  columnCount: number;
  blankCounts: Record<string, number>;
  numericTotals: Record<string, number>;
  formulaCount: number;
  formulaErrors: number;
}

export function validateWorkbook(workbook: ParsedWorkbook): SheetValidationSummary[] {
  return workbook.sheets.map((originalSheet) => {
    const sheet: ParsedSheet = {
      name: originalSheet.name,
      columns: [...originalSheet.columns],
      rows: originalSheet.rows.map((r) => [...r]),
      ...(originalSheet.formulas ? { formulas: { ...originalSheet.formulas } } : {}),
    };

    const { formulaCount, errorCount } = evaluateSheetFormulasInPlace(sheet);
    const blankCounts: Record<string, number> = {};
    const numericTotals: Record<string, number> = {};

    sheet.columns.forEach((col, colIdx) => {
      let blanks = 0;
      let numericSeen = false;
      let sum = 0;

      for (const row of sheet.rows) {
        const val = row[colIdx] ?? null;
        if (isBlank(val)) {
          blanks += 1;
        } else {
          const num = toComparableNumber(val);
          if (num !== null) {
            numericSeen = true;
            sum += num;
          }
        }
      }

      blankCounts[col] = blanks;
      if (numericSeen) {
        numericTotals[col] = Number(sum.toFixed(6));
      }
    });

    return {
      sheet: sheet.name,
      rowCount: sheet.rows.length,
      columnCount: sheet.columns.length,
      blankCounts,
      numericTotals,
      formulaCount,
      formulaErrors: errorCount,
    };
  });
}
