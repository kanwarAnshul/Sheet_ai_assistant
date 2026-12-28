import { describe, expect, it } from "vitest";
import request from "supertest";
import JSZip from "jszip";
import type { ModelAdapter, ModelTurnRequest } from "../agent/adapter";
import { createApp } from "../app";
import { makeMemoryStore, makeTestEnv } from "./test-store";

const AUTH = "Bearer token-alice";

function makePdf(lines: string[]): Buffer {
  const content =
    "BT /F1 24 Tf 72 720 Td " +
    lines.map((l) => `(${l.replace(/([()\\])/g, "\\$1")}) Tj 0 -28 Td`).join(" ") +
    " ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, "utf8");
}

async function makeDocx(paragraphs: string[]): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
  );
  zip.folder("_rels")!.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  const body = paragraphs
    .map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`)
    .join("");
  zip.folder("word")!.file(
    "document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

describe("document uploads (txt/pdf/docx/json/image)", () => {
  it("accepts .txt and previews its lines as a Text sheet", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const up = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", Buffer.from("hello sheetkrova\nsecond line", "utf8"), "notes.txt");
    expect(up.status).toBe(201);
    expect(up.body.sheets).toEqual([{ name: "Text", rowCount: 2, columnCount: 1 }]);

    const preview = await request(app)
      .get(`/files/${up.body.file.id}/preview`)
      .set("Authorization", AUTH);
    expect(preview.status).toBe(200);
    expect(preview.body.columns).toEqual(["Text"]);
    expect(preview.body.rows).toEqual([["hello sheetkrova"], ["second line"]]);
  });

  it("extracts text from .pdf uploads", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const up = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", makePdf(["Hello Pdf World"]), "report.pdf");
    expect(up.status).toBe(201);

    const preview = await request(app)
      .get(`/files/${up.body.file.id}/preview`)
      .set("Authorization", AUTH);
    expect(preview.status).toBe(200);
    expect(JSON.stringify(preview.body.rows)).toContain("Hello Pdf World");
  });

  it("extracts text from .docx uploads", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });
    const docx = await makeDocx(["Quarterly revenue grew", "Costs fell by ten percent"]);

    const up = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", docx, "memo.docx");
    expect(up.status).toBe(201);

    const preview = await request(app)
      .get(`/files/${up.body.file.id}/preview`)
      .set("Authorization", AUTH);
    expect(preview.status).toBe(200);
    expect(JSON.stringify(preview.body.rows)).toContain("Quarterly revenue grew");
    expect(JSON.stringify(preview.body.rows)).toContain("Costs fell by ten percent");
  });

  it("converts .json arrays to rows and objects to pretty text", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const up = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach(
        "file",
        Buffer.from(JSON.stringify([{ a: 1, b: "x" }, { a: 2, b: "y" }]), "utf8"),
        "data.json"
      );
    expect(up.status).toBe(201);
    expect(up.body.sheets[0].columnCount).toBe(2);

    const preview = await request(app)
      .get(`/files/${up.body.file.id}/preview`)
      .set("Authorization", AUTH);
    expect(preview.body.rows).toEqual([[1, "x"], [2, "y"]]);
  });

  it("accepts images with metadata sheet and serves the original download", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });
    // 1x1 transparent PNG
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );

    const up = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", png, "chart.png");
    expect(up.status).toBe(201);
    expect(up.body.sheets).toEqual([{ name: "Image", rowCount: 5, columnCount: 2 }]);

    const dl = await request(app)
      .get(`/files/${up.body.file.id}/download`)
      .set("Authorization", AUTH)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(dl.status).toBe(200);
    expect(dl.headers["content-type"]).toContain("image/png");
    expect((dl.body as Buffer).equals(png)).toBe(true);
  });

  it("rejects unsupported types and corrupt documents", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const bad = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", Buffer.from("hello"), "notes.exe");
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("INVALID_FILE_TYPE");

    const corruptPdf = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", Buffer.from("not a pdf at all"), "broken.pdf");
    expect(corruptPdf.status).toBe(400);
  });

  it("accepts videos up to 20 MB even when the document limit is lower", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv({ maxFileSizeBytes: 1024 * 1024 }) });

    const up = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", Buffer.alloc(11 * 1024 * 1024, 1), "lecture.mp4");
    expect(up.status).toBe(201);
    expect(up.body.sheets).toEqual([{ name: "Video", rowCount: 3, columnCount: 2 }]);
  });

  it("injects attachment content into the agent prompt context", async () => {
    const { store } = makeMemoryStore();
    let seenUserText = "";
    const adapter: ModelAdapter = {
      provider: "mock",
      isHosted: true,
      async nextStep(req: ModelTurnRequest) {
        const first = req.messages.find((m) => m.role === "user");
        if (first && first.role === "user") seenUserText = first.content;
        return { toolCall: { name: "finish", args: { summary: "Done with attachments." } } };
      },
    };
    const app = createApp({ store, env: makeTestEnv(), modelAdapter: adapter });

    const att = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", Buffer.from("ATTACHMENT_MARKER_42 quarterly numbers", "utf8"), "notes.txt");
    expect(att.status).toBe(201);

    const target = await request(app)
      .post("/files")
      .set("Authorization", AUTH)
      .attach("file", Buffer.from("name,score\nAsha,9\n", "utf8"), "scores.csv");
    expect(target.status).toBe(201);

    const res = await request(app)
      .post(`/files/${target.body.file.id}/tasks`)
      .set("Authorization", AUTH)
      .send({
        request: "Summarize the attachment into the sheet.",
        attachmentFileIds: [att.body.file.id],
      });
    expect(res.status).toBe(201);
    // The stored task request stays exactly what the user typed...
    expect(res.body.task.request).toBe("Summarize the attachment into the sheet.");
    // ...while the agent saw the attachment content appended.
    expect(seenUserText).toContain("ATTACHMENT_MARKER_42");
    expect(seenUserText).toContain("notes.txt");
  });
});
