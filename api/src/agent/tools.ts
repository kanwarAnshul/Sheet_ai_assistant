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
    description: `Run ONE allowed structured operation on a temporary copy of the workbook. The operation object MUST match exactly one of these shapes (S = sheet name string, C = column name string; every op except create_sheet requires "sheet"):
{"op":"dedupe","sheet":S,"keys":[C,...],"keep":"first"|"last"}
{"op":"clean","sheet":S,"columns":[C,...],"trim":true/false,"case":"lower"|"upper"|"title","dateFormat":"YYYY-MM-DD"|"DD/MM/YYYY"|"MM/DD/YYYY"|"ISO"}
{"op":"filter","sheet":S,"column":C,"operator":"eq"|"neq"|"contains"|"not_contains"|"gt"|"gte"|"lt"|"lte"|"is_blank"|"not_blank","value":<optional>}
{"op":"sort","sheet":S,"column":C,"direction":"asc"|"desc"}
{"op":"rename","sheet":S,"mappings":{"OldName":"NewName"}}
{"op":"reorder","sheet":S,"order":[C,...]}
{"op":"drop","sheet":S,"columns":[C,...]}
{"op":"split","sheet":S,"column":C,"separator":"x","newColumns":[C,C,...]}
{"op":"merge","sheet":S,"columns":[C,...],"separator":" ","newColumn":C,"dropSource":true/false}
{"op":"fill","sheet":S,"column":C,"mode":"constant"|"forward"|"backward","value":<optional>,"onlyBlanks":true/false}
{"op":"add_formula","sheet":S,"column":C,"template":"={ColumnA}+{ColumnB}"} (template uses {Column Name} placeholders)
{"op":"lookup","sheet":S,"sourceSheet":S2,"key":C,"sourceKey":<optional C>,"columnsToBring":[C,...]}
{"op":"group_summary","sheet":S,"groupColumns":[C,...],"measures":[{"column":C,"agg":"count"|"sum"|"avg"|"min"|"max","as":"name"}],"newSheetName":"N"}
{"op":"create_sheet","name":"N","columns":[C,...],"rows":[[cell,...],...]}
{"op":"append_rows","sheet":S,"rows":[[cell,...],...]} — add row(s) to an EXISTING sheet (rows aligned to that sheet's columns); use this whenever the user says "add a row", not create_sheet
Example sort: {"op":"sort","sheet":"Sheet1","column":"Score","direction":"desc"}. Do NOT invent fields (e.g. no "sort_by" array, no "ascending"/"descending").`,
    parameters: {
      type: "object",
      properties: {
        operation: {
          type: "object",
          description:
            "Structured operation object. MUST include op (one of the documented ops) plus that op's fields, e.g. {\"op\":\"clean\",\"sheet\":\"Sheet1\",\"columns\":[\"Name\"],\"trim\":true} for trimming whitespace.",
          properties: {
            op: {
              type: "string",
              enum: [
                "dedupe", "clean", "filter", "sort", "rename", "reorder", "drop",
                "split", "merge", "fill", "add_formula", "lookup", "group_summary", "create_sheet", "append_rows",
              ],
            },
            sheet: { type: "string" },
            name: { type: "string" },
            columns: { type: "array", items: { type: "string" } },
            keys: { type: "array", items: { type: "string" } },
            column: { type: "string" },
            trim: { type: "boolean" },
            case: { type: "string", enum: ["lower", "upper", "title"] },
            dateFormat: { type: "string" },
            operator: { type: "string" },
            value: { description: "Any JSON value (string/number/boolean/null)" },
            direction: { type: "string", enum: ["asc", "desc"] },
            mappings: { type: "object" },
            order: { type: "array", items: { type: "string" } },
            separator: { type: "string" },
            newColumns: { type: "array", items: { type: "string" } },
            newColumn: { type: "string" },
            dropSource: { type: "boolean" },
            mode: { type: "string", enum: ["constant", "forward", "backward"] },
            onlyBlanks: { type: "boolean" },
            template: { type: "string" },
            sourceSheet: { type: "string" },
            sourceKey: { type: "string" },
            columnsToBring: { type: "array", items: { type: "string" } },
            groupColumns: { type: "array", items: { type: "string" } },
            measures: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  column: { type: "string" },
                  agg: { type: "string" },
                  as: { type: "string" },
                },
              },
            },
            newSheetName: { type: "string" },
            keep: { type: "string", enum: ["first", "last"] },
            rows: {
              type: "array",
              items: { type: "array", description: "Row cells (strings/numbers/booleans/null)" },
            },
          },
          required: ["op"],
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
      `Unknown tool "${toolName}". Only allowed SheetKrova tools may be called.`,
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
      // Normalize common model mistakes: double-wrapped operation
      // ({operation:{operation:{op:...}}}), op fields passed directly, and
      // invented op names for trim/dedupe intent.
      let normalizedInput: unknown = rawInput;
      if (rawInput && typeof rawInput === "object") {
        const input = rawInput as Record<string, unknown>;
        const inner = input.operation;
        if (inner && typeof inner === "object" && "operation" in inner) {
          normalizedInput = { operation: (inner as Record<string, unknown>).operation };
        } else if (typeof input.op === "string") {
          normalizedInput = { operation: rawInput };
        }
      }
      // Infer a missing op discriminator from alternate keys or field shape
      // (models commonly send "name"/"type" instead of "op", or omit it).
      let opObj: Record<string, unknown> | string | undefined = (
        normalizedInput as { operation?: unknown } | null
      )?.operation as Record<string, unknown> | string | undefined;
      if (typeof opObj === "string") {
        // Model sent the operation as a bare op-name string or a JSON string.
        let parsedString: unknown;
        try {
          parsedString = JSON.parse(opObj);
        } catch {
          parsedString = undefined;
        }
        if (parsedString && typeof parsedString === "object") {
          normalizedInput = { operation: parsedString };
          opObj = parsedString as Record<string, unknown>;
        } else {
          normalizedInput = { operation: { op: opObj } };
          opObj = { op: opObj };
        }
      }
      if (opObj && typeof opObj === "object" && typeof opObj.op !== "string") {
        const alt = opObj.name ?? opObj.type ?? opObj.action;
        if (typeof alt === "string" && alt.trim() !== "") {
          opObj.op = alt;
        } else if ("trim" in opObj || "case" in opObj || "dateFormat" in opObj) {
          opObj.op = "clean";
          opObj.trim = opObj.trim ?? true;
        } else if ("template" in opObj) {
          opObj.op = "add_formula";
        } else if ("mappings" in opObj) {
          opObj.op = "rename";
        } else if ("order" in opObj) {
          opObj.op = "reorder";
        } else if ("keys" in opObj) {
          opObj.op = "dedupe";
        } else if ("sourceSheet" in opObj) {
          opObj.op = "lookup";
        } else if ("groupColumns" in opObj || "measures" in opObj) {
          opObj.op = "group_summary";
        } else if ("rows" in opObj && "sheet" in opObj && !("name" in opObj)) {
          opObj.op = "append_rows";
        }
      }
      // Map invented trim/dedupe ops onto the real operations.
      if (opObj && typeof opObj.op === "string") {
        const opName = opObj.op.toLowerCase();
        if (["trim", "trim_whitespace", "trim_spaces", "whitespace"].includes(opName)) {
          const sheetName = typeof opObj.sheet === "string" ? opObj.sheet : undefined;
          const targetSheet = workbook.sheets.find((s) => s.name === sheetName) ?? workbook.sheets[0];
          const cols =
            Array.isArray(opObj.columns) && opObj.columns.length > 0
              ? (opObj.columns as string[])
              : targetSheet?.columns ?? [];
          normalizedInput = {
            operation: {
              op: "clean",
              sheet: sheetName ?? targetSheet?.name,
              columns: cols,
              trim: true,
              ...(typeof opObj.case === "string" ? { case: opObj.case } : {}),
            },
          };
        } else if (
          ["remove_duplicates", "remove_duplicate_rows", "deduplicate", "unique"].includes(opName)
        ) {
          normalizedInput = {
            operation: {
              op: "dedupe",
              sheet: opObj.sheet,
              keys: Array.isArray(opObj.keys) ? opObj.keys : opObj.columns ?? [],
              keep: opObj.keep === "last" ? "last" : "first",
            },
          };
        }
      }
      const parsed = runOperationInputSchema.safeParse(normalizedInput);
      if (!parsed.success) {
        const receivedOp =
          opObj && typeof opObj.op === "string" ? opObj.op : "(missing)";
        const issues = parsed.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".") || "operation"}: ${i.message}`)
          .join("; ");
        throw new HttpError(
          400,
          `Invalid operation "${receivedOp}" passed to run_operation. Valid ops: dedupe, clean, filter, sort, rename, reorder, drop, split, merge, fill, add_formula, lookup, group_summary, create_sheet, append_rows. To trim whitespace use {"op":"clean","sheet":S,"columns":[...],"trim":true}. Problems: ${issues}`,
          "INVALID_OPERATION",
          parsed.error.flatten()
        );
      }
      // Guard: a create_sheet with no data rows almost always means the model
      // described the sheet instead of populating it (observed live: prompt-
      // first creation finished with 0 rows). Reject so the retry populates
      // actual rows in the same call.
      if (
        parsed.data.operation.op === "create_sheet" &&
        parsed.data.operation.rows.length === 0
      ) {
        throw new HttpError(
          400,
          `create_sheet for "${parsed.data.operation.name}" has no data rows. Populate "rows" in this same call with one inner array per data record (matching the requested count, each inner array aligned to columns ${JSON.stringify(parsed.data.operation.columns)}). Do not finish with an empty created sheet; if the user truly wants an empty template, include one placeholder row and say so in the summary.`,
          "INVALID_OPERATION"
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
