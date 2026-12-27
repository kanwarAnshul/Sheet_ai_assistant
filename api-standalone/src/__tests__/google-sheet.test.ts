import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { exportWorkbookToXlsx } from "../engine/export";
import { getSuggestionFromDisposition, parseGoogleSheetUrl } from "../engine/google-sheet";
import type { ParsedWorkbook } from "../engine/import";
import { makeMemoryStore, makeTestEnv } from "./test-store";

const SHEET_ID = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";
const AUTH = "Bearer token-alice";

const sampleWorkbook: ParsedWorkbook = {
  format: "xlsx",
  warnings: [],
  sheets: [
    {
      name: "Sales",
      columns: ["Region", "Amount"],
      rows: [
        ["West", 24500],
        ["North", 18200],
      ],
    },
    {
      name: "Team",
      columns: ["Name", "City"],
      rows: [["Asha Patel", "Pune"]],
    },
  ],
};

function makeApp(envOverrides: Parameters<typeof makeTestEnv>[0] = {}) {
  const { store } = makeMemoryStore();
  return { store, app: createApp({ store, env: makeTestEnv(envOverrides) }) };
}

function responseWithBody(body: Buffer | string, init?: ResponseInit): Response {
  return new Response(body, init);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Google Sheet link import", () => {
  it("parses common Google Sheets URL shapes", () => {
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=123`)).toEqual({
      spreadsheetId: SHEET_ID,
      gid: "123",
    });
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/u/0/d/${SHEET_ID}/edit?usp=sharing`)).toEqual({
      spreadsheetId: SHEET_ID,
    });
    expect(parseGoogleSheetUrl(`docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=Sales`)).toEqual({
      spreadsheetId: SHEET_ID,
      sheet: "Sales",
    });
  });

  it("rejects non-Google or malformed links", () => {
    for (const bad of [
      "https://evil.example.com/spreadsheets/d/" + SHEET_ID + "/edit",
      "https://docs.google.com/spreadsheets/d/short/edit",
      "https://docs.google.com/document/d/" + SHEET_ID + "/edit",
      "not a url",
      "",
    ]) {
      expect(() => parseGoogleSheetUrl(bad)).toThrow();
    }
  });

  it("parses Content-Disposition suggestions safely", () => {
    expect(getSuggestionFromDisposition(`attachment;filename="Q1 Sales.xlsx"`)).toBe("Q1 Sales.xlsx");
    expect(getSuggestionFromDisposition(`attachment;filename="old.csv";filename*=UTF-8''Q1%20Sales.xlsx`)).toBe(
      "Q1 Sales.xlsx"
    );
    expect(getSuggestionFromDisposition(null)).toBeUndefined();
  });

  it("imports a public Google Sheet (all tabs), creates version 1, and keeps the agent pipeline working", async () => {
    const { app, store } = makeApp();
    const xlsx = await exportWorkbookToXlsx(sampleWorkbook);
    const fetchMock = vi.fn().mockResolvedValue(
      responseWithBody(xlsx, {
        status: 200,
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": `attachment;filename="Regional Sales.xlsx"`,
        },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .send({ googleSheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0` });

    expect(res.status).toBe(201);
    expect(res.body.file.name).toBe("Regional Sales.xlsx");
    expect(res.body.version).toBe(1);
    expect(res.body.source).toBe("google_sheet");
    expect(res.body.sheets.map((s: { name: string }) => s.name)).toEqual(["Sales", "Team"]);

    // Built export URL uses only the parsed ID on docs.google.com (SSRF-safe)
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx`
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "manual" });

    // The imported file behaves like any uploaded workbook in preview/tasks
    const preview = await request(app)
      .get(`/files/${res.body.file.id}/preview?sheet=Sales`)
      .set("Authorization", AUTH);
    expect(preview.status).toBe(200);
    expect(preview.body.columns).toEqual(["Region", "Amount"]);
    expect(preview.body.rows).toEqual([
      ["West", 24500],
      ["North", 18200],
    ]);
    expect(store.getLatestVersion(res.body.file.id)).toBeTruthy();
  });

  it("returns a clear error for private sheets that redirect to Google sign-in", async () => {
    const { app } = makeApp();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: "https://accounts.google.com/ServiceLogin?continue=..." },
        })
      )
    );

    const res = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .send({ googleSheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit` });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("GOOGLE_SHEET_NOT_PUBLIC");
    expect(res.body.error).toContain("Anyone with the link");
  });

  it("blocks redirects to untrusted hosts", async () => {
    const { app } = makeApp();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: "https://169.254.169.254/latest/meta-data" },
        })
      )
    );

    const res = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .send({ googleSheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit` });

    expect(res.status).toBe(502);
    expect(res.body.code).toBe("GOOGLE_SHEET_FETCH_FAILED");
  });

  it("falls back to single-tab CSV export when XLSX export fails", async () => {
    const { app } = makeApp();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("error", { status: 500 }))
      .mockResolvedValueOnce(
        responseWithBody("Region,Amount\nWest,24500\nNorth,18200\n", {
          status: 200,
          headers: { "content-type": "text/csv" },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const res = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .send({
        googleSheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=42`,
        name: "Imported Sales",
      });

    expect(res.status).toBe(201);
    expect(res.body.file.name).toBe("Imported Sales.csv");
    expect(res.body.sheets[0]).toEqual({ name: "Sheet1", rowCount: 2, columnCount: 2 });
    expect(fetchMock.mock.calls[1][0]).toBe(
      `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=42`
    );
  });

  it("enforces the file size limit on exported Google Sheets", async () => {
    const { app } = makeApp({ maxFileSizeBytes: 1024 });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        responseWithBody("x".repeat(2048), {
          status: 200,
          headers: { "content-type": "text/csv" },
        })
      )
    );

    const res = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .send({ googleSheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit` });

    expect(res.status).toBe(413);
    expect(res.body.code).toBe("FILE_TOO_LARGE");
  });

  it("requires authentication", async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post("/files")
      .send({ googleSheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit` });
    expect(res.status).toBe(401);
  });
});
