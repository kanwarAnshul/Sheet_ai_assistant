import { z } from "zod";

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ROWS = 50_000;
export const ALLOWED_EXTENSIONS = [".xlsx", ".csv"] as const;

export const userRoleSchema = z.enum(["member", "admin"]);

export const profileSchema = z.object({
  id: z.string().uuid(),
  name: z.string().nullable(),
  role: userRoleSchema,
  email: z.string().email().optional(),
});

export const signUpSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export const importGoogleSheetSchema = z.object({
  googleSheetUrl: z
    .string()
    .trim()
    .min(1, "Google Sheet link is required")
    .max(2048, "Google Sheet link is too long"),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120, "File name must be 120 characters or fewer")
    .optional(),
});

export const createBlankFileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "File name is required")
    .max(120, "File name must be 120 characters or fewer"),
  sheetName: z
    .string()
    .trim()
    .min(1)
    .max(31, "Excel sheet names must be 31 characters or fewer")
    .default("Sheet1"),
  columns: z
    .array(z.string().trim().min(1).max(100))
    .min(1, "Provide at least one column")
    .max(100)
    .default(["Column A", "Column B", "Column C"]),
});

export const previewQuerySchema = z.object({
  sheet: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
});

export const fileIdParamSchema = z.object({
  id: z.string().uuid("Invalid file ID"),
});

export const cellValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const fileSummarySchema = z.object({
  id: z.string().uuid(),
  owner_id: z.string().uuid(),
  name: z.string(),
  created_at: z.string(),
  latest_version: z.number().int().min(1).optional(),
});

export const sheetMetaSchema = z.object({
  name: z.string(),
  rowCount: z.number().int().min(0),
  columnCount: z.number().int().min(0),
});

export const previewResponseSchema = z.object({
  file: fileSummarySchema,
  version: z.number().int().min(1),
  sheets: z.array(sheetMetaSchema),
  activeSheet: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(cellValueSchema)),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  totalRows: z.number().int().min(0),
  totalPages: z.number().int().min(1),
  warnings: z.array(z.string()),
});
