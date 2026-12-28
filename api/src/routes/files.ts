import crypto from "node:crypto";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import {
  createBlankFileSchema,
  exportFormatSchema,
  fileIdParamSchema,
  importGoogleSheetSchema,
  previewQuerySchema,
  restoreVersionSchema,
} from "@sheetagent/shared";
import {
  exportWorkbookToCsv,
  exportWorkbookToPdf,
  exportWorkbookToXlsx,
} from "../engine/export";
import { evaluateSheetFormulasInPlace } from "../engine/formula";
import { fetchGoogleSheet, parseGoogleSheetUrl } from "../engine/google-sheet";
import {
  createBlankWorkbookBuffer,
  getAllowedExtension,
  getContentTypeForExtension,
  getSheetMeta,
  parseSpreadsheetBuffer,
  sanitizeFilename,
} from "../engine/import";
import { assertFileOwnership, type AuthenticatedRequest } from "../lib/auth";
import type { AppEnv } from "../lib/env";
import { HttpError } from "../lib/errors";
import type { DataStore } from "../lib/supabase";

export function createFilesRouter(store: DataStore, env: AppEnv) {
  const router = Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      // Videos (prompt attachments) are allowed up to 20 MB; the parser
      // still enforces the configured limit for spreadsheets/documents.
      fileSize: Math.max(env.maxFileSizeBytes, 20 * 1024 * 1024),
      files: 1,
    },
  });

  // GET /files - list files owned by the current user
  router.get("/", async (req: AuthenticatedRequest, res, next) => {
    try {
      const files = await store.listFiles(req.user!.id);
      res.json({ files });
    } catch (err) {
      next(err);
    }
  });

  // POST /files - upload a .xlsx/.csv file, import a public Google Sheet link,
  // or create a new blank .xlsx sheet (JSON body)
  router.post(
    "/",
    (req, res, next) => {
      if (req.is("multipart/form-data")) {
        upload.single("file")(req, res, (err) => {
          if (err instanceof multer.MulterError) {
            if (err.code === "LIMIT_FILE_SIZE") {
              const limitMb = Math.round(env.maxFileSizeBytes / (1024 * 1024));
              next(
                new HttpError(
                  413,
                  `File exceeds the ${limitMb} MB size limit.`,
                  "FILE_TOO_LARGE"
                )
              );
              return;
            }
            next(new HttpError(400, err.message, "UPLOAD_ERROR"));
            return;
          }
          next(err);
        });
        return;
      }
      next();
    },
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.user!.id;

        if (req.file) {
          const safeName = sanitizeFilename(req.file.originalname);
          const ext = getAllowedExtension(safeName);

          // Validate file contents, macro absence, and row limits before storing
          const parsed = await parseSpreadsheetBuffer({
            buffer: req.file.buffer,
            filename: safeName,
            maxRows: env.maxRows,
            maxFileSizeBytes: env.maxFileSizeBytes,
          });

          const objectKey = `${userId}/${crypto.randomUUID()}/v1${ext}`;
          const contentType = getContentTypeForExtension(ext);

          const { file, version } = await store.createFileWithVersion({
            ownerId: userId,
            name: safeName,
            storagePath: objectKey,
            buffer: req.file.buffer,
            contentType,
          });

          res.status(201).json({
            file,
            version: version.number,
            sheets: getSheetMeta(parsed),
            warnings: parsed.warnings,
          });
          return;
        }

        // JSON request: import a public Google Sheet by link
        if (req.body && typeof req.body === "object" && "googleSheetUrl" in req.body) {
          const parsedInput = importGoogleSheetSchema.safeParse(req.body);
          if (!parsedInput.success) {
            throw new HttpError(
              400,
              "Enter a valid Google Sheet link.",
              "VALIDATION_ERROR",
              parsedInput.error.flatten()
            );
          }

          const ref = parseGoogleSheetUrl(parsedInput.data.googleSheetUrl);
          const imported = await fetchGoogleSheet(ref, { maxBytes: env.maxFileSizeBytes });

          const rawName =
            parsedInput.data.name ||
            imported.suggestedName ||
            `Google Sheet ${ref.spreadsheetId.slice(0, 8)}`;
          const ext = imported.format === ".csv" ? ".csv" : ".xlsx";
          const baseName = sanitizeFilename(rawName).replace(/\.(xlsx|csv)$/i, "");
          const safeName = `${baseName || "Google Sheet"}${ext}`;

          const parsed = await parseSpreadsheetBuffer({
            buffer: imported.buffer,
            filename: safeName,
            maxRows: env.maxRows,
            maxFileSizeBytes: env.maxFileSizeBytes,
          });

          const objectKey = `${userId}/${crypto.randomUUID()}/v1${ext}`;
          const contentType =
            ext === ".csv"
              ? "text/csv"
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

          const { file, version } = await store.createFileWithVersion({
            ownerId: userId,
            name: safeName,
            storagePath: objectKey,
            buffer: imported.buffer,
            contentType,
          });

          res.status(201).json({
            file,
            version: version.number,
            sheets: getSheetMeta(parsed),
            warnings: [
              ...parsed.warnings,
              "Imported from a public Google Sheet. Changes are saved as new SheetKrova versions and do not write back to Google Sheets.",
            ],
            source: "google_sheet",
          });
          return;
        }

        // JSON request: create a new blank workbook
        const parsedInput = createBlankFileSchema.safeParse(req.body);
        if (!parsedInput.success) {
          throw new HttpError(
            400,
            "Invalid blank file request.",
            "VALIDATION_ERROR",
            parsedInput.error.flatten()
          );
        }

        const baseName = sanitizeFilename(parsedInput.data.name);
        const filename = baseName.toLowerCase().endsWith(".xlsx")
          ? baseName
          : `${baseName}.xlsx`;

        const buffer = await createBlankWorkbookBuffer({
          sheetName: parsedInput.data.sheetName,
          columns: parsedInput.data.columns,
        });

        const objectKey = `${userId}/${crypto.randomUUID()}/v1.xlsx`;
        const { file, version } = await store.createFileWithVersion({
          ownerId: userId,
          name: filename,
          storagePath: objectKey,
          buffer,
          contentType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });

        res.status(201).json({
          file,
          version: version.number,
          sheets: [
            {
              name: parsedInput.data.sheetName,
              rowCount: 0,
              columnCount: parsedInput.data.columns.length,
            },
          ],
          warnings: [],
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /files/:id/preview - paginated preview for any sheet tab
  router.get("/:id/preview", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = fileIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid file ID.", "VALIDATION_ERROR");
      }

      const queryResult = previewQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        throw new HttpError(
          400,
          "Invalid preview query parameters.",
          "VALIDATION_ERROR",
          queryResult.error.flatten()
        );
      }

      const file = await assertFileOwnership(store, idResult.data.id, req.user!.id);
      const latestVersion = await store.getLatestVersion(file.id);
      if (!latestVersion) {
        throw new HttpError(404, "No version found for this file.", "NOT_FOUND");
      }

      const buffer = await store.downloadFile(latestVersion.storage_path);
      const storageExt = path.extname(latestVersion.storage_path) || path.extname(file.name);
      const filenameForParse = file.name.toLowerCase().endsWith(storageExt.toLowerCase())
        ? file.name
        : `${file.name}${storageExt}`;

      const workbook = await parseSpreadsheetBuffer({
        buffer,
        filename: filenameForParse,
        maxRows: env.maxRows,
        maxFileSizeBytes: env.maxFileSizeBytes,
      });

      const requestedSheet = queryResult.data.sheet;
      const activeSheetObj =
        (requestedSheet
          ? workbook.sheets.find((s) => s.name === requestedSheet)
          : workbook.sheets[0]) ?? workbook.sheets[0];

      if (requestedSheet && activeSheetObj.name !== requestedSheet) {
        throw new HttpError(
          404,
          `Sheet "${requestedSheet}" was not found in this file.`,
          "SHEET_NOT_FOUND"
        );
      }

      const totalRows = activeSheetObj.rows.length;
      const pageSize = queryResult.data.pageSize;
      const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
      const page = Math.min(queryResult.data.page, totalPages);
      const start = (page - 1) * pageSize;

      // Evaluate formulas for preview display without modifying the stored original
      evaluateSheetFormulasInPlace(activeSheetObj);
      const rows = activeSheetObj.rows.slice(start, start + pageSize);

      res.json({
        file: { ...file, latest_version: latestVersion.number },
        version: latestVersion.number,
        sheets: getSheetMeta(workbook),
        activeSheet: activeSheetObj.name,
        columns: activeSheetObj.columns,
        rows,
        page,
        pageSize,
        totalRows,
        totalPages,
        warnings: workbook.warnings,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /files/:id/download - the stored original bytes (any supported type)
  router.get("/:id/download", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = fileIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid file ID.", "VALIDATION_ERROR");
      }
      const file = await assertFileOwnership(store, idResult.data.id, req.user!.id);
      const latestVersion = await store.getLatestVersion(file.id);
      if (!latestVersion) {
        throw new HttpError(404, "No version found for this file.", "NOT_FOUND");
      }
      const buffer = await store.downloadFile(latestVersion.storage_path);
      const ext = path.extname(latestVersion.storage_path) || path.extname(file.name);
      res.setHeader("Content-Type", getContentTypeForExtension(ext));
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${sanitizeFilename(file.name)}"`
      );
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  // DELETE /files/:id - delete owned file and all stored versions
  router.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = fileIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid file ID.", "VALIDATION_ERROR");
      }

      const file = await assertFileOwnership(store, idResult.data.id, req.user!.id);
      const versions = await store.listVersions(file.id);
      const storagePaths = versions.map((v) => v.storage_path);
      await store.deleteFile(file.id, storagePaths);

      res.json({ deleted: true, id: file.id });
    } catch (err) {
      next(err);
    }
  });

  // GET /files/:id/versions - list all versions for an owned file (never exposing storage paths)
  router.get("/:id/versions", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = fileIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid file ID.", "VALIDATION_ERROR");
      }

      const file = await assertFileOwnership(store, idResult.data.id, req.user!.id);
      const versions = await store.listVersions(file.id);

      res.json({
        file,
        versions: versions.map((v) => ({
          id: v.id,
          file_id: v.file_id,
          number: v.number,
          created_at: v.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /files/:id/restore - restore an earlier version by saving a NEW copy (never overwriting)
  router.post("/:id/restore", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = fileIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid file ID.", "VALIDATION_ERROR");
      }

      const bodyResult = restoreVersionSchema.safeParse(req.body);
      if (!bodyResult.success) {
        throw new HttpError(
          400,
          "Provide a valid versionNumber to restore.",
          "VALIDATION_ERROR",
          bodyResult.error.flatten()
        );
      }

      const file = await assertFileOwnership(store, idResult.data.id, req.user!.id);
      const versions = await store.listVersions(file.id);
      const targetVersion = versions.find(
        (v) => v.number === bodyResult.data.versionNumber
      );

      if (!targetVersion) {
        throw new HttpError(
          404,
          `Version ${bodyResult.data.versionNumber} was not found.`,
          "VERSION_NOT_FOUND"
        );
      }

      const buffer = await store.downloadFile(targetVersion.storage_path);
      const ext = path.extname(targetVersion.storage_path) || ".xlsx";
      const contentType =
        ext === ".csv"
          ? "text/csv"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

      const maxNum = versions.reduce((acc, v) => Math.max(acc, v.number), 0);
      const objectKey = `${req.user!.id}/${file.id}/v${maxNum + 1}-${crypto.randomUUID()}${ext}`;

      const newVersion = await store.addVersion({
        fileId: file.id,
        storagePath: objectKey,
        buffer,
        contentType,
      });

      res.status(201).json({
        restoredFrom: targetVersion.number,
        version: {
          id: newVersion.id,
          file_id: newVersion.file_id,
          number: newVersion.number,
          created_at: newVersion.created_at,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /files/:id/export?format=xlsx|csv|pdf&sheet=...
  router.get("/:id/export", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = fileIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid file ID.", "VALIDATION_ERROR");
      }

      const formatResult = exportFormatSchema.safeParse(req.query.format ?? "xlsx");
      if (!formatResult.success) {
        throw new HttpError(
          400,
          "Invalid export format. Use xlsx, csv, or pdf.",
          "VALIDATION_ERROR"
        );
      }

      const sheetName =
        typeof req.query.sheet === "string" && req.query.sheet.trim().length > 0
          ? req.query.sheet.trim()
          : undefined;

      const file = await assertFileOwnership(store, idResult.data.id, req.user!.id);
      const latestVersion = await store.getLatestVersion(file.id);
      if (!latestVersion) {
        throw new HttpError(404, "No version found for this file.", "NOT_FOUND");
      }

      const rawBuffer = await store.downloadFile(latestVersion.storage_path);
      const storageExt =
        path.extname(latestVersion.storage_path) || path.extname(file.name);
      const filenameForParse = file.name.toLowerCase().endsWith(storageExt.toLowerCase())
        ? file.name
        : `${file.name}${storageExt}`;

      const workbook = await parseSpreadsheetBuffer({
        buffer: rawBuffer,
        filename: filenameForParse,
        maxRows: env.maxRows,
        maxFileSizeBytes: env.maxFileSizeBytes,
      });

      const baseName = path.basename(file.name, path.extname(file.name)) || "sheet";
      const safeBase = sanitizeFilename(baseName).replace(/\s+/g, "_");
      const format = formatResult.data;

      if (format === "xlsx") {
        const out = await exportWorkbookToXlsx(workbook);
        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${safeBase}_v${latestVersion.number}.xlsx"`
        );
        res.send(out);
        return;
      }

      if (format === "csv") {
        const { csv, sheetName: exportedSheet } = exportWorkbookToCsv(workbook, sheetName);
        const safeSheet = sanitizeFilename(exportedSheet).replace(/\s+/g, "_");
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${safeBase}_${safeSheet}_v${latestVersion.number}.csv"`
        );
        res.send(csv);
        return;
      }

      const pdfBuffer = await exportWorkbookToPdf(workbook, file.name, sheetName);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeBase}_v${latestVersion.number}.pdf"`
      );
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
