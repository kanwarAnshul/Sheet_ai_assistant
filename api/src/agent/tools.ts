import {
  agentToolNameSchema,
  askUserInputSchema,
  finishInputSchema,
  inspectSheetInputSchema,
  runOperationInputSchema,
  sampleValuesInputSchema,
  validateInputSchema,
  type AgentToolName,
  type CellValue,
  type OperationResult,
  type SheetOperation,
} from "@sheetagent/shared";
import type { ParsedSheet, ParsedWorkbook } from "../engine/import";
import { applyOperation, validateWorkbook } from "../engine/operations";
import { HttpError } from "../lib/errors";
import { maskSampleValues } from "./mask";

export interface ToolDefinition {
  name: AgentToolName;
  description: string;
  parameters: Record<string, unknown>;
}

export const AGENT_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: "inspect_sheet",
    description:
      "Inspect a sheet tab to see its columns, inferred types, row count, and blank counts per column. If sheet is omitted or invalid, returns available sheet names.",
    parameters: {
      type: "object",
      properties: {
        sheet: { type: "string", description: "Sheet tab name to inspect." },
      },
      required: ["sheet"],
    },
  },
  {
    name: "sample_values",
    description:
      "Fetch up to 10 sample values from a column (personal values are masked for hosted models).",
    parameters: {
      type: "object",
      properties: {
        sheet: { type: "string" },
        column: { type: "string" },
      },
      required: ["sheet", "column"],
    },
  },
  {
    name: "run_operation",
    description:
      "Run one allowed structured operation on a temporary copy of the workbook. Allowed ops: dedupe, clean, filter, sort, rename, reorder, drop, split, merge, fill, add_formula, lookup, group_summary, create_sheet.",
    parameters: {
      type: "object",
      properties: {
        operation: {
          type: "object",
          description: "Structured operation object with an 'op' field.",
        },
      },
      required: ["operation"],
    },
  },
  {
    name: "validate",
    description:
      "Validate the current temporary workbook: returns row counts, blank counts, numeric totals, and formula errors.",
    parameters: {
      type: "object",
      properties: {
        checks: {
          type: "array",
          items: { type: "string" },
        },
      },
    },
  },
  {
    name: "ask_user",
    description:
      "Pause the run and ask the user a clarifying question when a column or rule is unclear.",
    parameters: {
      type: "object",
      properties: {
        question: { type: "string" },
        choices: { type: "array", items: { type: "string" } },
      },
      required: ["question"],
    },
  },
  {
    name: "finish",
    description:
      "Complete the run and open the review screen with a short plain-language summary of what changed and anything left unresolved.",
    parameters: {
      type: "object",
      properties: {
        summary: { type: "string" },
      },
      required: ["summary"],
    },
  },
];

function inferColumnType(sheet: ParsedSheet, colIdx: number): string {
  let nums = 0;
  let bools = 0;
  let strings = 0;
  let dates = 0;
  let sampled = 0;

  for (const row of sheet.rows) {
    if (sampled >= 200) break;
    const val: CellValue = row[colIdx] ?? null;
    if (val === null || val === "") continue;
    sampled += 1;
    if (typeof val === "number") nums += 1;
    else if (typeof val === "boolean") bools += 1;
    else if (typeof val === "string") {
      if (/^\d{4}-\d{2}-\d{2}/.test(val)) dates += 1;
      else if (val.trim() !== "" && Number.isFinite(Number(val))) nums += 1;
      else strings += 1;
    }
  }

  if (sampled === 0) return "empty";
  if (nums === sampled) return "number";
  if (bools === sampled) return "boolean";
  if (dates === sampled) return "date";
  if (strings === sampled) return "text";
  return "mixed";
}

export type ToolExecutionOutcome =
  | {
      kind: "continue";
      result: unknown;
      workbook: ParsedWorkbook;
      appliedOperation?: SheetOperation;
      operationResult?: OperationResult;
    }
  | {
      kind: "pause";
      question: string;
      choices?: string[];
      result: { status: "waiting"; question: string; choices?: string[] };
    }
  | {
      kind: "finish";
      summary: string;
      result: { status: "review"; summary: string };
    };

export function executeAgentTool(params: {
  toolName: string;
  rawInput: unknown;
  workbook: ParsedWorkbook;
  isHostedProvider: boolean;
}): ToolExecutionOutcome {
  const { toolName, rawInput, workbook, isHostedProvider } = params;

  const nameCheck = agentToolNameSchema.safeParse(toolName);
  if (!nameCheck.success) {
    throw new HttpError(
      400,
      `Unknown tool "${toolName}". Only allowed SheetAgent tools may be called.`,
      "UNKNOWN_TOOL"
    );
  }

  switch (nameCheck.data) {
    case "inspect_sheet": {
      const parsed = inspectSheetInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new HttpError(400, "Invalid input for inspect_sheet.", "INVALID_TOOL_INPUT");
      }
      const sheet = workbook.sheets.find((s) => s.name === parsed.data.sheet);
      if (!sheet) {
        return {
          kind: "continue",
          workbook,
          result: {
            error: `Sheet "${parsed.data.sheet}" not found.`,
            availableSheets: workbook.sheets.map((s) => s.name),
          },
        };
      }

      const columns = sheet.columns.map((col, idx) => {
        let blankCount = 0;
        for (const row of sheet.rows) {
          const val = row[idx];
          if (val === null || val === undefined || (typeof val === "string" && val.trim() === "")) {
            blankCount += 1;
          }
        }
        return {
          name: col,
          type: inferColumnType(sheet, idx),
          blankCount,
        };
      });

      return {
        kind: "continue",
        workbook,
        result: {
          sheet: sheet.name,
          availableSheets: workbook.sheets.map((s) => s.name),
          rowCount: sheet.rows.length,
          columnCount: sheet.columns.length,
          columns,
        },
      };
    }

    case "sample_values": {
      const parsed = sampleValuesInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new HttpError(400, "Invalid input for sample_values.", "INVALID_TOOL_INPUT");
      }
      const sheet = workbook.sheets.find((s) => s.name === parsed.data.sheet);
      if (!sheet) {
        throw new HttpError(404, `Sheet "${parsed.data.sheet}" not found.`, "SHEET_NOT_FOUND");
      }
      const colIdx = sheet.columns.indexOf(parsed.data.column);
      if (colIdx === -1) {
        throw new HttpError(
          400,
          `Column "${parsed.data.column}" not found on "${sheet.name}".`,
          "COLUMN_NOT_FOUND"
        );
      }

      const rawSamples = sheet.rows.slice(0, 10).map((r) => r[colIdx] ?? null);
      const values = maskSampleValues(rawSamples, isHostedProvider);
      return {
        kind: "continue",
        workbook,
        result: {
          sheet: sheet.name,
          column: parsed.data.column,
          masked: isHostedProvider,
          values,
        },
      };
    }

    case "run_operation": {
      const parsed = runOperationInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "Invalid or unknown operation passed to run_operation.",
          "INVALID_OPERATION",
          parsed.error.flatten()
        );
      }
      const { workbook: nextWorkbook, result } = applyOperation(
        workbook,
        parsed.data.operation
      );
      return {
        kind: "continue",
        workbook: nextWorkbook,
        appliedOperation: parsed.data.operation,
        operationResult: result,
        result,
      };
    }

    case "validate": {
      const parsed = validateInputSchema.safeParse(rawInput ?? {});
      if (!parsed.success) {
        throw new HttpError(400, "Invalid input for validate.", "INVALID_TOOL_INPUT");
      }
      const summaries = validateWorkbook(workbook);
      return {
        kind: "continue",
        workbook,
        result: {
          checks: parsed.data.checks,
          sheets: summaries,
          hasFormulaErrors: summaries.some((s) => s.formulaErrors > 0),
        },
      };
    }

    case "ask_user": {
      const parsed = askUserInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new HttpError(400, "Invalid input for ask_user.", "INVALID_TOOL_INPUT");
      }
      return {
        kind: "pause",
        question: parsed.data.question,
        choices: parsed.data.choices,
        result: {
          status: "waiting",
          question: parsed.data.question,
          ...(parsed.data.choices ? { choices: parsed.data.choices } : {}),
        },
      };
    }

    case "finish": {
      const parsed = finishInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new HttpError(400, "Invalid input for finish.", "INVALID_TOOL_INPUT");
      }
      return {
        kind: "finish",
        summary: parsed.data.summary,
        result: {
          status: "review",
          summary: parsed.data.summary,
        },
      };
    }
  }
}
