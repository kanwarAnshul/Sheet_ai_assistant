import { describe, expect, it } from "vitest";
import type { SheetOperation } from "@sheetagent/shared";
import type { ModelAdapter } from "../agent/adapter";
import { createInitialAgentState, runAgentLoop } from "../agent/loop";
import type { ParsedWorkbook } from "../engine/import";

interface BenchmarkCase {
  id: number;
  name: string;
  request: string;
  operations: SheetOperation[];
  verify: (wb: ParsedWorkbook) => void;
}

function baseWorkbook(): ParsedWorkbook {
  return {
    format: "xlsx",
    warnings: [],
    sheets: [
      {
        name: "Staff",
        columns: ["employee_id", "full_name", "dept", "salary", "bonus", "joined", "status"],
        rows: [
          ["E01", "  alice   smith ", "ops", 1000, 100, "2024/01/05", "active"],
          ["E02", "BOB JONES", "finance", 2000, null, "05/03/2024", "active"],
          ["E01", "alice smith", "ops", 1000, 100, "2024-01-05", "active"],
          ["E03", "carol lee", null, 1500, 200, "not-a-date", "inactive"],
          ["E04", "dave kim", "ops", 2500, 50, "2024-12-31", "active"],
          ["E05", "eve patel", "hr", 1800, 150, "2024-06-15", "active"],
        ],
      },
      {
        name: "Depts",
        columns: ["dept", "manager", "cost_center"],
        rows: [
          ["ops", "VP Ops", "CC-100"],
          ["finance", "CFO", "CC-200"],
          ["hr", "VP HR", "CC-300"],
        ],
      },
    ],
  };
}

const BENCHMARK_TASKS: BenchmarkCase[] = [
  {
    id: 1,
    name: "Dedupe Staff keeping first",
    request: "Remove duplicate employee_id rows, keeping the first.",
    operations: [{ op: "dedupe", sheet: "Staff", keys: ["employee_id"], keep: "first" }],
    verify: (wb) => expect(wb.sheets[0].rows).toHaveLength(5),
  },
  {
    id: 2,
    name: "Dedupe Staff keeping last",
    request: "Remove duplicate employee_id rows, keeping the last.",
    operations: [{ op: "dedupe", sheet: "Staff", keys: ["employee_id"], keep: "last" }],
    verify: (wb) => {
      expect(wb.sheets[0].rows).toHaveLength(5);
      expect(wb.sheets[0].rows[1][1]).toBe("alice smith");
    },
  },
  {
    id: 3,
    name: "Trim extra spaces in full_name",
    request: "Trim extra whitespace in full_name.",
    operations: [{ op: "clean", sheet: "Staff", columns: ["full_name"], trim: true }],
    verify: (wb) => expect(wb.sheets[0].rows[0][1]).toBe("alice smith"),
  },
  {
    id: 4,
    name: "Title-case full_name",
    request: "Trim and title-case full_name.",
    operations: [{ op: "clean", sheet: "Staff", columns: ["full_name"], trim: true, case: "title" }],
    verify: (wb) => expect(wb.sheets[0].rows[1][1]).toBe("Bob Jones"),
  },
  {
    id: 5,
    name: "Upper-case dept",
    request: "Uppercase all department codes.",
    operations: [{ op: "clean", sheet: "Staff", columns: ["dept"], case: "upper" }],
    verify: (wb) => {
      expect(wb.sheets[0].rows[0][2]).toBe("OPS");
      expect(wb.sheets[0].rows[3][2]).toBeNull();
    },
  },
  {
    id: 6,
    name: "Lower-case status",
    request: "Lowercase status values.",
    operations: [{ op: "clean", sheet: "Staff", columns: ["status"], case: "lower" }],
    verify: (wb) => expect(wb.sheets[0].rows[0][6]).toBe("active"),
  },
  {
    id: 7,
    name: "Standardize dates to YYYY-MM-DD",
    request: "Format joined dates as YYYY-MM-DD and leave odd dates untouched.",
    operations: [{ op: "clean", sheet: "Staff", columns: ["joined"], dateFormat: "YYYY-MM-DD" }],
    verify: (wb) => {
      expect(wb.sheets[0].rows[0][5]).toBe("2024-01-05");
      expect(wb.sheets[0].rows[3][5]).toBe("not-a-date");
    },
  },
  {
    id: 8,
    name: "Standardize dates to DD/MM/YYYY",
    request: "Format joined dates as DD/MM/YYYY.",
    operations: [{ op: "clean", sheet: "Staff", columns: ["joined"], dateFormat: "DD/MM/YYYY" }],
    verify: (wb) => expect(wb.sheets[0].rows[0][5]).toBe("05/01/2024"),
  },
  {
    id: 9,
    name: "Filter active employees",
    request: "Keep only active employees.",
    operations: [{ op: "filter", sheet: "Staff", column: "status", operator: "eq", value: "active" }],
    verify: (wb) => expect(wb.sheets[0].rows).toHaveLength(5),
  },
  {
    id: 10,
    name: "Filter high earners >= 2000",
    request: "Show employees earning at least 2000.",
    operations: [{ op: "filter", sheet: "Staff", column: "salary", operator: "gte", value: 2000 }],
    verify: (wb) => expect(wb.sheets[0].rows).toHaveLength(2),
  },
  {
    id: 11,
    name: "Filter missing dept rows",
    request: "Keep only rows where dept is blank.",
    operations: [{ op: "filter", sheet: "Staff", column: "dept", operator: "is_blank" }],
    verify: (wb) => expect(wb.sheets[0].rows).toHaveLength(1),
  },
  {
    id: 12,
    name: "Filter non-blank bonus rows",
    request: "Exclude rows missing a bonus.",
    operations: [{ op: "filter", sheet: "Staff", column: "bonus", operator: "not_blank" }],
    verify: (wb) => expect(wb.sheets[0].rows).toHaveLength(5),
  },
  {
    id: 13,
    name: "Sort by salary descending",
    request: "Sort Staff by salary highest first.",
    operations: [{ op: "sort", sheet: "Staff", column: "salary", direction: "desc" }],
    verify: (wb) => expect(wb.sheets[0].rows[0][3]).toBe(2500),
  },
  {
    id: 14,
    name: "Sort by bonus ascending (blanks last)",
    request: "Sort Staff by bonus ascending.",
    operations: [{ op: "sort", sheet: "Staff", column: "bonus", direction: "asc" }],
    verify: (wb) => expect(wb.sheets[0].rows.at(-1)?.[4]).toBeNull(),
  },
  {
    id: 15,
    name: "Rename columns",
    request: "Rename full_name to name and dept to department.",
    operations: [
      { op: "rename", sheet: "Staff", mappings: { full_name: "name", dept: "department" } },
    ],
    verify: (wb) => {
      expect(wb.sheets[0].columns).toContain("name");
      expect(wb.sheets[0].columns).toContain("department");
    },
  },
  {
    id: 16,
    name: "Reorder columns",
    request: "Put employee_id and full_name first.",
    operations: [{ op: "reorder", sheet: "Staff", order: ["full_name", "employee_id"] }],
    verify: (wb) => expect(wb.sheets[0].columns.slice(0, 2)).toEqual(["full_name", "employee_id"]),
  },
  {
    id: 17,
    name: "Drop unused bonus column",
    request: "Remove the bonus column.",
    operations: [{ op: "drop", sheet: "Staff", columns: ["bonus"] }],
    verify: (wb) => expect(wb.sheets[0].columns).not.toContain("bonus"),
  },
  {
    id: 18,
    name: "Split full_name into first and last",
    request: "Trim and split full_name into first_name and last_name.",
    operations: [
      { op: "clean", sheet: "Staff", columns: ["full_name"], trim: true },
      { op: "split", sheet: "Staff", column: "full_name", separator: " ", newColumns: ["first_name", "last_name"] },
    ],
    verify: (wb) => expect(wb.sheets[0].rows[0].slice(-2)).toEqual(["alice", "smith"]),
  },
  {
    id: 19,
    name: "Merge employee_id and dept into label",
    request: "Combine employee_id and dept into label.",
    operations: [
      { op: "merge", sheet: "Staff", columns: ["employee_id", "dept"], separator: "-", newColumn: "label" },
    ],
    verify: (wb) => expect(wb.sheets[0].rows[0].at(-1)).toBe("E01-ops"),
  },
  {
    id: 20,
    name: "Fill missing dept with constant",
    request: "Fill blank dept cells with 'unknown'.",
    operations: [{ op: "fill", sheet: "Staff", column: "dept", mode: "constant", value: "unknown", onlyBlanks: true }],
    verify: (wb) => expect(wb.sheets[0].rows[3][2]).toBe("unknown"),
  },
  {
    id: 21,
    name: "Forward fill missing dept",
    request: "Forward-fill blank dept values.",
    operations: [{ op: "fill", sheet: "Staff", column: "dept", mode: "forward" }],
    verify: (wb) => expect(wb.sheets[0].rows[3][2]).toBe("ops"),
  },
  {
    id: 22,
    name: "Backward fill missing bonus",
    request: "Backward-fill blank bonus values.",
    operations: [{ op: "fill", sheet: "Staff", column: "bonus", mode: "backward" }],
    verify: (wb) => expect(wb.sheets[0].rows[1][4]).toBe(100),
  },
  {
    id: 23,
    name: "Add total_comp formula column",
    request: "Add a total_comp formula summing salary and bonus.",
    operations: [{ op: "add_formula", sheet: "Staff", column: "total_comp", template: "={salary}+{bonus}" }],
    verify: (wb) => {
      const idx = wb.sheets[0].columns.indexOf("total_comp");
      expect(wb.sheets[0].rows[0][idx]).toBe(1100);
      expect(wb.sheets[0].rows[1][idx]).toBe(2000);
    },
  },
  {
    id: 24,
    name: "Add IF band formula column",
    request: "Add a band formula labeling salary >= 2000 as Senior else Junior.",
    operations: [
      { op: "add_formula", sheet: "Staff", column: "band", template: '=IF({salary}>=2000,"Senior","Junior")' },
    ],
    verify: (wb) => {
      const idx = wb.sheets[0].columns.indexOf("band");
      expect(wb.sheets[0].rows[0][idx]).toBe("Junior");
      expect(wb.sheets[0].rows[1][idx]).toBe("Senior");
    },
  },
  {
    id: 25,
    name: "Lookup manager from Depts",
    request: "Bring manager from Depts matching dept.",
    operations: [{ op: "lookup", sheet: "Staff", sourceSheet: "Depts", key: "dept", columnsToBring: ["manager"] }],
    verify: (wb) => {
      const idx = wb.sheets[0].columns.indexOf("manager");
      expect(wb.sheets[0].rows[0][idx]).toBe("VP Ops");
      expect(wb.sheets[0].rows[3][idx]).toBeNull();
    },
  },
  {
    id: 26,
    name: "Lookup manager and cost_center",
    request: "Bring manager and cost_center from Depts.",
    operations: [
      { op: "lookup", sheet: "Staff", sourceSheet: "Depts", key: "dept", columnsToBring: ["manager", "cost_center"] },
    ],
    verify: (wb) => {
      const ccIdx = wb.sheets[0].columns.indexOf("cost_center");
      expect(wb.sheets[0].rows[5][ccIdx]).toBe("CC-300");
    },
  },
  {
    id: 27,
    name: "Group summary headcount and salary by dept",
    request: "Summarize Staff by dept with headcount and total salary.",
    operations: [
      {
        op: "group_summary",
        sheet: "Staff",
        groupColumns: ["dept"],
        measures: [
          { agg: "count", as: "headcount" },
          { column: "salary", agg: "sum", as: "total_salary" },
        ],
        newSheetName: "DeptSummary",
      },
    ],
    verify: (wb) => {
      const sumSheet = wb.sheets.find((s) => s.name === "DeptSummary");
      expect(sumSheet?.rows.find((r) => r[0] === "ops")).toEqual(["ops", 3, 4500]);
    },
  },
  {
    id: 28,
    name: "Dedupe then group summary",
    request: "Deduplicate employees first, then summarize salary by dept.",
    operations: [
      { op: "dedupe", sheet: "Staff", keys: ["employee_id"], keep: "first" },
      {
        op: "group_summary",
        sheet: "Staff",
        groupColumns: ["dept"],
        measures: [{ column: "salary", agg: "sum", as: "total_salary" }],
        newSheetName: "UniqueSummary",
      },
    ],
    verify: (wb) => {
      const sumSheet = wb.sheets.find((s) => s.name === "UniqueSummary");
      expect(sumSheet?.rows.find((r) => r[0] === "ops")).toEqual(["ops", 3500]);
    },
  },
  {
    id: 29,
    name: "Create new Checklist sheet",
    request: "Create a Checklist sheet with Task and Owner columns.",
    operations: [
      {
        op: "create_sheet",
        name: "Checklist",
        columns: ["Task", "Owner"],
        rows: [["Review payroll", "Alice"], ["Send report", "Bob"]],
      },
    ],
    verify: (wb) => {
      const sheet = wb.sheets.find((s) => s.name === "Checklist");
      expect(sheet?.rows).toHaveLength(2);
    },
  },
  {
    id: 30,
    name: "Full weekly cleanup pipeline",
    request: "Dedupe, clean names, standardize dates, add total_comp, and filter active.",
    operations: [
      { op: "dedupe", sheet: "Staff", keys: ["employee_id"], keep: "first" },
      { op: "clean", sheet: "Staff", columns: ["full_name"], trim: true, case: "title" },
      { op: "clean", sheet: "Staff", columns: ["joined"], dateFormat: "YYYY-MM-DD" },
      { op: "filter", sheet: "Staff", column: "status", operator: "eq", value: "active" },
      { op: "add_formula", sheet: "Staff", column: "total_comp", template: "={salary}+{bonus}" },
    ],
    verify: (wb) => {
      expect(wb.sheets[0].rows).toHaveLength(4);
      expect(wb.sheets[0].rows[0][1]).toBe("Alice Smith");
      expect(wb.sheets[0].rows[0][5]).toBe("2024-01-05");
      const idx = wb.sheets[0].columns.indexOf("total_comp");
      expect(wb.sheets[0].rows[0][idx]).toBe(1100);
    },
  },
];

describe("30 agent benchmark tasks (deterministic harness)", () => {
  for (const tc of BENCHMARK_TASKS) {
    it(`Task ${tc.id}: ${tc.name}`, async () => {
      const plan = [
        { toolCall: { name: "inspect_sheet", args: { sheet: "Staff" } } },
        ...tc.operations.map((operation) => ({
          toolCall: { name: "run_operation", args: { operation } },
        })),
        { toolCall: { name: "validate", args: { checks: ["row_counts", "totals", "formula_errors"] } } },
        { toolCall: { name: "finish", args: { summary: `Completed: ${tc.name}` } } },
      ];

      let i = 0;
      const adapter: ModelAdapter = {
        provider: "mock",
        isHosted: true,
        async nextStep() {
          return plan[i++] ?? { toolCall: { name: "finish", args: { summary: "Done." } } };
        },
      };

      const state = createInitialAgentState({
        taskId: `bench-${tc.id}`,
        fileId: `file-${tc.id}`,
        userId: "bench-user",
        request: tc.request,
        workbook: baseWorkbook(),
      });

      const finalState = await runAgentLoop({ state, adapter });
      expect(finalState.status).toBe("review");
      tc.verify(finalState.workingWorkbook);
    });
  }
});
