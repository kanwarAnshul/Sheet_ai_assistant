import ExcelJS from "exceljs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { makeMemoryStore, makeTestEnv } from "./test-store";

async function makeMultiTabXlsxBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const staff = wb.addWorksheet("Staff");
  staff.addRow(["employee_id", "name", "dept"]);
  staff.addRow(["E01", "Alice Example", "Ops"]);
  staff.addRow(["E02", "Bob Example", null]);
  staff.addRow(["E03", "Carol Example", "Finance"]);

  const sales = wb.addWorksheet("Sales");
  sales.addRow(["month", "total"]);
  sales.addRow(["Jan", 1200]);
  sales.addRow(["Feb", 1500]);

  const ab = await wb.xlsx.writeBuffer();
  return Buffer.from(ab);
}

describe("Phase 1 API", () => {
  it("exposes public /health endpoint", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("rejects missing, invalid, and uninvited tokens", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const missing = await request(app).get("/files");
    expect(missing.status).toBe(401);

    const invalid = await request(app)
      .get("/files")
      .set("Authorization", "Bearer bad-token");
    expect(invalid.status).toBe(401);

    const uninvited = await request(app)
      .get("/me")
      .set("Authorization", "Bearer token-uninvited");
    expect(uninvited.status).toBe(403);
    expect(uninvited.body.code).toBe("NOT_INVITED");
  });

  it("returns profile for invited user on /me", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const res = await request(app)
      .get("/me")
      .set("Authorization", "Bearer token-alice");
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe("admin");
    expect(res.body.user.name).toBe("Alice Dummy");
  });

  it("uploads CSV, preserves blanks, and paginates preview", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const csvLines = ["id,name,notes"];
    for (let i = 1; i <= 5; i += 1) {
      csvLines.push(`${i},Item ${i},${i % 2 === 0 ? "" : "ok"}`);
    }
    const csvBuffer = Buffer.from(csvLines.join("\n"), "utf8");

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", csvBuffer, "items.csv");

    expect(upload.status).toBe(201);
    expect(upload.body.version).toBe(1);
    expect(upload.body.sheets).toEqual([
      { name: "Sheet1", rowCount: 5, columnCount: 3 },
    ]);

    const fileId = upload.body.file.id as string;

    const previewPage1 = await request(app)
      .get(`/files/${fileId}/preview?page=1&pageSize=2`)
      .set("Authorization", "Bearer token-alice");

    expect(previewPage1.status).toBe(200);
    expect(previewPage1.body.columns).toEqual(["id", "name", "notes"]);
    expect(previewPage1.body.rows).toHaveLength(2);
    expect(previewPage1.body.rows[1][2]).toBeNull();
    expect(previewPage1.body.totalRows).toBe(5);
    expect(previewPage1.body.totalPages).toBe(3);

    const previewPage3 = await request(app)
      .get(`/files/${fileId}/preview?page=3&pageSize=2`)
      .set("Authorization", "Bearer token-alice");
    expect(previewPage3.status).toBe(200);
    expect(previewPage3.body.rows).toHaveLength(1);
    expect(previewPage3.body.rows[0][0]).toBe("5");
  });

  it("uploads multi-tab XLSX and previews every tab", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });
    const xlsxBuffer = await makeMultiTabXlsxBuffer();

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", xlsxBuffer, "company_dummy.xlsx");

    expect(upload.status).toBe(201);
    expect(upload.body.sheets).toHaveLength(2);

    const fileId = upload.body.file.id as string;

    const salesPreview = await request(app)
      .get(`/files/${fileId}/preview?sheet=Sales`)
      .set("Authorization", "Bearer token-alice");
    expect(salesPreview.status).toBe(200);
    expect(salesPreview.body.activeSheet).toBe("Sales");
    expect(salesPreview.body.columns).toEqual(["month", "total"]);
    expect(salesPreview.body.rows).toEqual([
      ["Jan", 1200],
      ["Feb", 1500],
    ]);

    const missingTab = await request(app)
      .get(`/files/${fileId}/preview?sheet=MissingTab`)
      .set("Authorization", "Bearer token-alice");
    expect(missingTab.status).toBe(404);
  });

  it("creates a blank workbook from JSON", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const created = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .send({
        name: "Weekly Report",
        sheetName: "Summary",
        columns: ["Date", "Owner", "Status"],
      });

    expect(created.status).toBe(201);
    expect(created.body.file.name).toBe("Weekly Report.xlsx");

    const preview = await request(app)
      .get(`/files/${created.body.file.id}/preview`)
      .set("Authorization", "Bearer token-alice");
    expect(preview.status).toBe(200);
    expect(preview.body.activeSheet).toBe("Summary");
    expect(preview.body.columns).toEqual(["Date", "Owner", "Status"]);
    expect(preview.body.rows).toEqual([]);
  });

  it("enforces file ownership across list, preview, and delete", async () => {
    const { store, blobs } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("a,b\n1,2\n", "utf8"), "alice_only.csv");
    expect(upload.status).toBe(201);
    const aliceFileId = upload.body.file.id as string;

    // Bob's list must be empty
    const bobList = await request(app)
      .get("/files")
      .set("Authorization", "Bearer token-bob");
    expect(bobList.status).toBe(200);
    expect(bobList.body.files).toEqual([]);

    // Bob cannot preview Alice's file
    const bobPreview = await request(app)
      .get(`/files/${aliceFileId}/preview`)
      .set("Authorization", "Bearer token-bob");
    expect(bobPreview.status).toBe(403);

    // Bob cannot delete Alice's file
    const bobDelete = await request(app)
      .delete(`/files/${aliceFileId}`)
      .set("Authorization", "Bearer token-bob");
    expect(bobDelete.status).toBe(403);

    // Alice can delete her own file and storage blob is removed
    const aliceDelete = await request(app)
      .delete(`/files/${aliceFileId}`)
      .set("Authorization", "Bearer token-alice");
    expect(aliceDelete.status).toBe(200);
    expect(blobs.size).toBe(0);
  });

  it("rejects macro-enabled files, unsupported types, oversize files, and too many rows", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({
      store,
      env: makeTestEnv({ maxFileSizeBytes: 512, maxRows: 3 }),
    });

    const xlsm = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("fake"), "macro.xlsm");
    expect(xlsm.status).toBe(400);

    const exe = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("hello"), "notes.exe");
    expect(exe.status).toBe(400);
    expect(exe.body.code).toBe("INVALID_FILE_TYPE");

    const vbaXlsx = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("zip-bytes-vbaProject.bin-here"), "sneaky.xlsx");
    expect(vbaXlsx.status).toBe(400);
    expect(vbaXlsx.body.code).toBe("MACROS_NOT_ALLOWED");

    const tooLarge = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.alloc(600, "a"), "big.csv");
    expect(tooLarge.status).toBe(413);

    const tooManyRows = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("h\n1\n2\n3\n4\n", "utf8"), "rows.csv");
    expect(tooManyRows.status).toBe(400);
    expect(tooManyRows.body.code).toBe("TOO_MANY_ROWS");
  });
});
