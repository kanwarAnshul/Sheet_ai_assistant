import ExcelJS from "exceljs";
import Papa from "papaparse";
import type { CellValue } from "@sheetagent/shared";
import { HttpError } from "../lib/errors";
import { evaluateSheetFormulasInPlace } from "./formula";
import type { ParsedSheet, ParsedWorkbook } from "./import";

const FORMULA_INJECTION_PREFIXES = ["=", "+", "-", "@", "\t", "\r"];

/**
 * Neutralize spreadsheet formula injection when exporting plain text to CSV/Excel.
 * Only applied to untrusted plain text values (never to real formula cells we explicitly hold).
 */
export function sanitizeCellForCsv(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  const str = String(value);
  if (str.length > 0 && FORMULA_INJECTION_PREFIXES.some((p) => str.startsWith(p))) {
    return `'${str}`;
  }
  return str;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cloneSheetForEval(sheet: ParsedSheet): ParsedSheet {
  return {
    name: sheet.name,
    columns: [...sheet.columns],
    rows: sheet.rows.map((r) => [...r]),
    ...(sheet.formulas ? { formulas: { ...sheet.formulas } } : {}),
  };
}

export async function exportWorkbookToXlsx(workbook: ParsedWorkbook): Promise<Buffer> {
  const excel = new ExcelJS.Workbook();

  for (const sheet of workbook.sheets) {
    const ws = excel.addWorksheet(sheet.name);
    if (sheet.columns.length > 0) {
      ws.addRow(sheet.columns);
    }

    const evalSheet = cloneSheetForEval(sheet);
    evaluateSheetFormulasInPlace(evalSheet);

    sheet.rows.forEach((row, rIdx) => {
      const excelRow = ws.addRow([]);
      row.forEach((val, cIdx) => {
        const cell = excelRow.getCell(cIdx + 1);
        const formula = sheet.formulas?.[`${rIdx}:${cIdx}`];
        if (formula) {
          const cleanFormula = formula.startsWith("=") ? formula.slice(1) : formula;
          const result = evalSheet.rows[rIdx]?.[cIdx] ?? undefined;
          cell.value = {
            formula: cleanFormula,
            ...(result !== null && result !== undefined ? { result } : {}),
          };
        } else if (
          typeof val === "string" &&
          val.length > 0 &&
          FORMULA_INJECTION_PREFIXES.some((p) => val.startsWith(p))
        ) {
          // Stop imported text from being interpreted as a formula on export
          cell.value = `'${val}`;
        } else {
          cell.value = val ?? null;
        }
      });
    });
  }

  const ab = await excel.xlsx.writeBuffer();
  return Buffer.from(ab);
}

export function exportWorkbookToCsv(
  workbook: ParsedWorkbook,
  sheetName?: string
): { csv: string; sheetName: string } {
  const target = sheetName
    ? workbook.sheets.find((s) => s.name === sheetName)
    : workbook.sheets[0];

  if (!target) {
    throw new HttpError(
      404,
      `Sheet "${sheetName ?? ""}" not found.`,
      "SHEET_NOT_FOUND"
    );
  }

  const evalSheet = cloneSheetForEval(target);
  evaluateSheetFormulasInPlace(evalSheet);

  const matrix: string[][] = [
    evalSheet.columns.map((c) => sanitizeCellForCsv(c)),
    ...evalSheet.rows.map((row) => row.map((v) => sanitizeCellForCsv(v))),
  ];

  return {
    csv: Papa.unparse(matrix),
    sheetName: target.name,
  };
}

export function buildPdfHtml(
  workbook: ParsedWorkbook,
  title: string,
  sheetName?: string
): string {
  const sheetsToRender = sheetName
    ? workbook.sheets.filter((s) => s.name === sheetName)
    : workbook.sheets;

  if (sheetsToRender.length === 0) {
    throw new HttpError(
      404,
      `Sheet "${sheetName ?? ""}" not found.`,
      "SHEET_NOT_FOUND"
    );
  }

  const sections = sheetsToRender
    .map((sheet) => {
      const evalSheet = cloneSheetForEval(sheet);
      evaluateSheetFormulasInPlace(evalSheet);

      const headerHtml = evalSheet.columns
        .map((c) => `<th>${escapeHtml(c)}</th>`)
        .join("");

      const bodyHtml = evalSheet.rows
        .map((row) => {
          const cells = row
            .map((v) => `<td>${v === null || v === undefined ? "" : escapeHtml(String(v))}</td>`)
            .join("");
          return `<tr>${cells}</tr>`;
        })
        .join("");

      return `
        <section class="sheet-section">
          <h2>${escapeHtml(evalSheet.name)}</h2>
          <table>
            <thead><tr>${headerHtml}</tr></thead>
            <tbody>${bodyHtml}</tbody>
          </table>
        </section>
      `;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 24px; font-size: 11px; }
    h1 { font-size: 18px; margin: 0 0 12px; }
    h2 { font-size: 13px; margin: 18px 0 8px; color: #334155; }
    table { width: 100%; border-collapse: collapse; table-layout: auto; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; word-break: break-word; }
    th { background: #f1f5f9; font-weight: 600; font-size: 10px; text-transform: uppercase; letter-spacing: 0.03em; }
    .sheet-section { page-break-after: auto; margin-bottom: 20px; }
    .meta { color: #64748b; font-size: 10px; margin-bottom: 16px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">Exported from SheetKrova · Clean table layout</div>
  ${sections}
</body>
</html>`;
}

export async function exportWorkbookToPdf(
  workbook: ParsedWorkbook,
  title: string,
  sheetName?: string
): Promise<Buffer> {
  const html = buildPdfHtml(workbook, title, sheetName);

  // Lazy-load playwright so unit tests without Chromium installed stay fast and clean.
  let playwrightModule: typeof import("playwright");
  try {
    playwrightModule = await import("playwright");
  } catch {
    throw new HttpError(
      501,
      "Playwright is not installed. Run npm install and npx playwright install chromium to enable PDF export.",
      "PDF_UNAVAILABLE"
    );
  }

  let browser: Awaited<ReturnType<typeof playwrightModule.chromium.launch>> | null = null;
  try {
    browser = await playwrightModule.chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdfBytes = await page.pdf({
      format: "A4",
      landscape: true,
      printBackground: true,
      margin: { top: "14mm", right: "12mm", bottom: "14mm", left: "12mm" },
    });
    return Buffer.from(pdfBytes);
  } catch (err) {
    throw new HttpError(
      500,
      `PDF export failed: ${err instanceof Error ? err.message : "unknown error"}. Ensure Chromium is installed (npx playwright install chromium).`,
      "PDF_EXPORT_FAILED"
    );
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}
