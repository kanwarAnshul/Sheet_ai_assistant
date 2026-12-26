import { z } from "zod";
import {
  cellValueSchema,
  createBlankFileSchema,
  fileSummarySchema,
  previewQuerySchema,
  previewResponseSchema,
  profileSchema,
  sheetMetaSchema,
  signUpSchema,
  userRoleSchema,
} from "./schemas";

export type UserRole = z.infer<typeof userRoleSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type CellValue = z.infer<typeof cellValueSchema>;
export type CreateBlankFileInput = z.infer<typeof createBlankFileSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type PreviewQuery = z.infer<typeof previewQuerySchema>;
export type FileSummary = z.infer<typeof fileSummarySchema>;
export type SheetMeta = z.infer<typeof sheetMetaSchema>;
export type PreviewResponse = z.infer<typeof previewResponseSchema>;

export interface ApiErrorBody {
  error: string;
  code?: string;
  details?: unknown;
}
