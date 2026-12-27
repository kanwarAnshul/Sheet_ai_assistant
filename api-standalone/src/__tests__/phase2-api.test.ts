import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import {
  buildPdfHtml,
  exportWorkbookToCsv,
  exportWorkbookToXlsx,
  sanitizeCellForCsv,
} from "../engine/export";
import { parseSpreadsheetBuffer, type ParsedWorkbook } from "../engine/import";
import { applyOperation } from "../engine/operations";
import { makeMemoryStore, makeTestEnv } from "./test-store";

describe("Phase 2 round-trip, export security, versions & restore", () => {
  it("preserves values and formulas in XLSX round-trip", async () => {
    const initial: ParsedWorkbook = {
      format: "xlsx",
      warnings: [],
      sheets: [
        {
          name: "Budget",
          columns: ["Item", "Qty", "Price"],
          rows: [
            ["Pens", 10, 2.5],
            ["Notebooks", 4, 8],
          ],
        },
      ],
    };

    const withFormula = applyOperation(initial, {
      op: "add_formula",
      sheet: "Budget",
      column: "Total",
      template: "={Qty}*{Price}",
    }).workbook;

    const exported = await exportWorkbookToXlsx(withFormula);
    const reimported = await parseSpreadsheetBuffer({
      buffer: exported,
      filename: "budget.xlsx",
      maxRows: 50_000,
      maxFileSizeBytes: 10 * 1024 * 1024,
    });

    expect(reimported.sheets[0].columns).toEqual(["Item", "Qty", "Price", "Total"]);
    expect(reimported.sheets[0].rows[0]).toEqual(["Pens", 10, 2.5, 25]);
    expect(reimported.sheets[0].rows[1]).toEqual(["Notebooks", 4, 8, 32]);
    expect(reimported.sheets[0].formulas?.["0:3"]).toBe("=B2*C2");
    expect(reimported.sheets[0].formulas?.["1:3"]).toBe("=B3*C3");
  });

  it("neutralizes formula injection on CSV and escapes HTML in PDF view", () => {
    expect(sanitizeCellForCsv('=HYPERLINK("http://evil")')).toBe('\'=HYPERLINK("http://evil")');
    expect(sanitizeCellForCsv("+1+2")).toBe("'+1+2");
    expect(sanitizeCellForCsv("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeCellForCsv("Safe text")).toBe("Safe text");
    expect(sanitizeCellForCsv(42)).toBe("42");

    const wb: ParsedWorkbook = {
      format: "csv",
      warnings: [],
      sheets: [
        {
          name: "Sheet1",
          columns: ["note"],
          rows: [['=cmd|"/c calc"!A0'], ["<script>alert(1)</script>"]],
        },
      ],
    };

    const { csv } = exportWorkbookToCsv(wb);
    expect(csv).toContain("'=cmd");

    const html = buildPdfHtml(wb, "Dummy <Report>");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Dummy &lt;Report&gt;");
  });

  it("lists versions, restores as a new version, exports XLSX/CSV, and enforces ownership", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("item,qty\nPen,10\n", "utf8"), "orders.csv");
    expect(upload.status).toBe(201);
    const fileId = upload.body.file.id as string;

    // Simulate a v2 edit saved in storage
    await store.addVersion({
      fileId,
      storagePath: `alice/${fileId}/v2.csv`,
      buffer: Buffer.from("item,qty\nPen,99\n", "utf8"),
      contentType: "text/csv",
    });

    const versionsRes = await request(app)
      .get(`/files/${fileId}/versions`)
      .set("Authorization", "Bearer token-alice");
    expect(versionsRes.status).toBe(200);
    expect(versionsRes.body.versions).toHaveLength(2);
    // Storage path must never be leaked to client
    expect(versionsRes.body.versions[0].storage_path).toBeUndefined();

    // Restore v1 -> creates v3 (never overwrites v1 or v2)
    const restoreRes = await request(app)
      .post(`/files/${fileId}/restore`)
      .set("Authorization", "Bearer token-alice")
      .send({ versionNumber: 1 });
    expect(restoreRes.status).toBe(201);
    expect(restoreRes.body.restoredFrom).toBe(1);
    expect(restoreRes.body.version.number).toBe(3);

    const preview = await request(app)
      .get(`/files/${fileId}/preview`)
      .set("Authorization", "Bearer token-alice");
    expect(preview.body.version).toBe(3);
    expect(preview.body.rows[0][1]).toBe("10");

    // Export CSV and XLSX work
    const csvExport = await request(app)
      .get(`/files/${fileId}/export?format=csv`)
      .set("Authorization", "Bearer token-alice");
    expect(csvExport.status).toBe(200);
    expect(csvExport.headers["content-type"]).toContain("text/csv");
    expect(csvExport.text).toContain("Pen,10");

    const xlsxExport = await request(app)
      .get(`/files/${fileId}/export?format=xlsx`)
      .set("Authorization", "Bearer token-alice");
    expect(xlsxExport.status).toBe(200);
    expect(xlsxExport.headers["content-type"]).toContain("spreadsheetml.sheet");

    // Ownership checks for Bob
    expect(
      (await request(app).get(`/files/${fileId}/versions`).set("Authorization", "Bearer token-bob"))
        .status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/files/${fileId}/restore`)
          .set("Authorization", "Bearer token-bob")
          .send({ versionNumber: 1 })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/files/${fileId}/export?format=csv`)
          .set("Authorization", "Bearer token-bob")
      ).status
    ).toBe(403);
  });
});
