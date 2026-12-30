import { z } from "zod";
import { cellValueSchema } from "./schemas";

export const dedupeOperationSchema = z.object({
  op: z.literal("dedupe"),
  sheet: z.string().min(1),
  keys: z.array(z.string().min(1)).min(1),
  keep: z.enum(["first", "last"]).default("first"),
});

export const cleanOperationSchema = z.object({
  op: z.literal("clean"),
  sheet: z.string().min(1),
  columns: z.array(z.string().min(1)).min(1),
  trim: z.boolean().optional(),
  case: z.enum(["lower", "upper", "title"]).optional(),
  dateFormat: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY", "ISO"]).optional(),
});

export const filterOperationSchema = z.object({
  op: z.literal("filter"),
  sheet: z.string().min(1),
  column: z.string().min(1),
  operator: z.enum([
    "eq",
    "neq",
    "contains",
    "not_contains",
    "gt",
    "gte",
    "lt",
    "lte",
    "is_blank",
    "not_blank",
  ]),
  value: cellValueSchema.optional(),
});

export const sortOperationSchema = z.object({
  op: z.literal("sort"),
  sheet: z.string().min(1),
  column: z.string().min(1),
  direction: z.enum(["asc", "desc"]).default("asc"),
});

export const renameOperationSchema = z.object({
  op: z.literal("rename"),
  sheet: z.string().min(1),
  mappings: z
    .record(z.string().min(1), z.string().min(1))
    .refine((obj) => Object.keys(obj).length > 0, "Provide at least one column rename"),
});

export const reorderOperationSchema = z.object({
  op: z.literal("reorder"),
  sheet: z.string().min(1),
  order: z.array(z.string().min(1)).min(1),
});

export const dropOperationSchema = z.object({
  op: z.literal("drop"),
  sheet: z.string().min(1),
  columns: z.array(z.string().min(1)).min(1),
});

export const splitOperationSchema = z.object({
  op: z.literal("split"),
  sheet: z.string().min(1),
  column: z.string().min(1),
  separator: z.string().min(1),
  newColumns: z.array(z.string().min(1)).min(2),
});

export const mergeOperationSchema = z.object({
  op: z.literal("merge"),
  sheet: z.string().min(1),
  columns: z.array(z.string().min(1)).min(2),
  separator: z.string().default(" "),
  newColumn: z.string().min(1),
  dropSource: z.boolean().optional(),
});

export const fillOperationSchema = z.object({
  op: z.literal("fill"),
  sheet: z.string().min(1),
  column: z.string().min(1),
  mode: z.enum(["constant", "forward", "backward"]).default("constant"),
  value: cellValueSchema.optional(),
  onlyBlanks: z.boolean().default(true),
});

export const addFormulaOperationSchema = z.object({
  op: z.literal("add_formula"),
  sheet: z.string().min(1),
  column: z.string().min(1),
  template: z.string().min(1),
});

export const lookupOperationSchema = z.object({
  op: z.literal("lookup"),
  sheet: z.string().min(1),
  sourceSheet: z.string().min(1),
  key: z.string().min(1),
  sourceKey: z.string().min(1).optional(),
  columnsToBring: z.array(z.string().min(1)).min(1),
});

export const summaryMeasureSchema = z.object({
  column: z.string().min(1).optional(),
  agg: z.enum(["count", "sum", "avg", "min", "max"]),
  as: z.string().min(1).optional(),
});

export const groupSummaryOperationSchema = z.object({
  op: z.literal("group_summary"),
  sheet: z.string().min(1),
  groupColumns: z.array(z.string().min(1)).min(1),
  measures: z.array(summaryMeasureSchema).min(1),
  newSheetName: z.string().min(1).max(31),
});

export const createSheetOperationSchema = z.object({
  op: z.literal("create_sheet"),
  name: z.string().min(1).max(31),
  columns: z.array(z.string().min(1)).min(1),
  rows: z.array(z.array(cellValueSchema)).default([]),
});

export const appendRowsOperationSchema = z.object({
  op: z.literal("append_rows"),
  sheet: z.string().min(1),
  rows: z.array(z.array(cellValueSchema)).min(1),
});

export const sheetOperationSchema = z.discriminatedUnion("op", [
  dedupeOperationSchema,
  cleanOperationSchema,
  filterOperationSchema,
  sortOperationSchema,
  renameOperationSchema,
  reorderOperationSchema,
  dropOperationSchema,
  splitOperationSchema,
  mergeOperationSchema,
  fillOperationSchema,
  addFormulaOperationSchema,
  lookupOperationSchema,
  groupSummaryOperationSchema,
  createSheetOperationSchema,
  appendRowsOperationSchema,
]);

export const operationResultSchema = z.object({
  op: z.string(),
  sheet: z.string(),
  rowsAdded: z.number().int().min(0),
  rowsRemoved: z.number().int().min(0),
  rowsChanged: z.number().int().min(0),
  cellsChanged: z.number().int().min(0),
  message: z.string(),
  warnings: z.array(z.string()).default([]),
});

export const versionSummarySchema = z.object({
  id: z.string().uuid(),
  file_id: z.string().uuid(),
  number: z.number().int().min(1),
  created_at: z.string(),
});

export const restoreVersionSchema = z.object({
  versionNumber: z.coerce.number().int().min(1),
});

export const exportFormatSchema = z.enum(["xlsx", "csv", "pdf"]);

export type SheetOperation = z.infer<typeof sheetOperationSchema>;
export type OperationResult = z.infer<typeof operationResultSchema>;
export type VersionSummary = z.infer<typeof versionSummarySchema>;
export type RestoreVersionInput = z.infer<typeof restoreVersionSchema>;
export type ExportFormat = z.infer<typeof exportFormatSchema>;
export type SummaryMeasure = z.infer<typeof summaryMeasureSchema>;
