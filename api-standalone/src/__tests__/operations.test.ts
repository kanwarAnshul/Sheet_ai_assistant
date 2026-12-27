import { describe, expect, it } from "vitest";
import type { ParsedWorkbook } from "../engine/import";
import { applyOperation, validateWorkbook } from "../engine/operations";
import { evaluateFormulaOnSheet } from "../engine/formula";

function sampleWorkbook(): ParsedWorkbook {
  return {
    format: "xlsx",
    warnings: [],
    sheets: [
      {
        name: "Staff",
        columns: ["employee_id", "full_name", "dept", "salary", "joined", "bonus"],
        rows: [
          ["E01", "  alice   smith ", "ops", 1000, "2024/01/05", 100],
          ["E02", "BOB JONES", "finance", 2000, "05/03/2024", null],
          ["E01", "alice smith", "ops", 1000, "2024-01-05", 100],
          ["E03", "carol lee", null, 1500, "not-a-date", 200],
          ["E04", "dave kim", "ops", 2500, "2024-12-31", 50],
        ],
      },
      {
        name: "Depts",
        columns: ["dept", "manager"],
        rows: [
          ["ops", "VP Ops"],
          ["finance", "CFO"],
        ],
      },
    ],
  };
}

describe("Sheet engine operations (Phase 2)", () => {
  it("rejects unknown operations and never mutates input", () => {
    const wb = sampleWorkbook();
    const snapshot = JSON.stringify(wb);
    expect(() =>
      applyOperation(wb, { op: "exec_js", code: "process.exit(1)" })
    ).toThrow(/Invalid or unknown/i);
    expect(JSON.stringify(wb)).toBe(snapshot);
  });

  it("dedupes keeping first or last", () => {
    const wb = sampleWorkbook();
    const first = applyOperation(wb, {
      op: "dedupe",
      sheet: "Staff",
      keys: ["employee_id"],
      keep: "first",
    });
    expect(first.result.rowsRemoved).toBe(1);
    expect(first.workbook.sheets[0].rows).toHaveLength(4);
    expect(first.workbook.sheets[0].rows[0][1]).toBe("  alice   smith ");

    const last = applyOperation(wb, {
      op: "dedupe",
      sheet: "Staff",
      keys: ["employee_id"],
      keep: "last",
    });
    expect(last.result.rowsRemoved).toBe(1);
    expect(last.workbook.sheets[0].rows[1][1]).toBe("alice smith");

    // Original unchanged
    expect(wb.sheets[0].rows).toHaveLength(5);
  });

  it("cleans trim, case, blanks, and odd dates", () => {
    const wb = sampleWorkbook();
    const { workbook, result } = applyOperation(wb, {
      op: "clean",
      sheet: "Staff",
      columns: ["full_name"],
      trim: true,
      case: "title",
    });

    expect(result.cellsChanged).toBeGreaterThan(0);
    expect(workbook.sheets[0].rows[0][1]).toBe("Alice Smith");
    expect(workbook.sheets[0].rows[1][1]).toBe("Bob Jones");

    const dates = applyOperation(workbook, {
      op: "clean",
      sheet: "Staff",
      columns: ["joined"],
      dateFormat: "YYYY-MM-DD",
    });
    expect(dates.result.warnings.some((w) => w.includes("could not be parsed"))).toBe(true);
    expect(dates.workbook.sheets[0].rows[0][4]).toBe("2024-01-05");
    expect(dates.workbook.sheets[0].rows[1][4]).toBe("2024-03-05");
    // Odd unparseable date stays untouched (never invented)
    expect(dates.workbook.sheets[0].rows[3][4]).toBe("not-a-date");
  });

  it("filters rows including blanks and numeric comparisons", () => {
    const wb = sampleWorkbook();
    const blankOnly = applyOperation(wb, {
      op: "filter",
      sheet: "Staff",
      column: "dept",
      operator: "is_blank",
    });
    expect(blankOnly.workbook.sheets[0].rows).toHaveLength(1);
    expect(blankOnly.workbook.sheets[0].rows[0][0]).toBe("E03");

    const highSalary = applyOperation(wb, {
      op: "filter",
      sheet: "Staff",
      column: "salary",
      operator: "gte",
      value: 2000,
    });
    expect(highSalary.workbook.sheets[0].rows).toHaveLength(2);
  });

  it("sorts numbers and pushes blanks to the bottom", () => {
    const wb = sampleWorkbook();
    const asc = applyOperation(wb, {
      op: "sort",
      sheet: "Staff",
      column: "bonus",
      direction: "asc",
    });
    const bonuses = asc.workbook.sheets[0].rows.map((r) => r[5]);
    expect(bonuses).toEqual([50, 100, 100, 200, null]);

    const desc = applyOperation(wb, {
      op: "sort",
      sheet: "Staff",
      column: "salary",
      direction: "desc",
    });
    expect(desc.workbook.sheets[0].rows[0][3]).toBe(2500);
  });

  it("renames, reorders, and drops columns safely", () => {
    let wb = sampleWorkbook();
    wb = applyOperation(wb, {
      op: "rename",
      sheet: "Staff",
      mappings: { full_name: "name" },
    }).workbook;
    expect(wb.sheets[0].columns).toContain("name");

    wb = applyOperation(wb, {
      op: "reorder",
      sheet: "Staff",
      order: ["name", "employee_id"],
    }).workbook;
    expect(wb.sheets[0].columns.slice(0, 2)).toEqual(["name", "employee_id"]);
    expect(wb.sheets[0].columns).toHaveLength(6);

    wb = applyOperation(wb, {
      op: "drop",
      sheet: "Staff",
      columns: ["bonus"],
    }).workbook;
    expect(wb.sheets[0].columns).not.toContain("bonus");
    expect(wb.sheets[0].rows[0]).toHaveLength(5);
  });

  it("splits and merges columns with blanks preserved", () => {
    let wb = sampleWorkbook();
    wb = applyOperation(wb, {
      op: "clean",
      sheet: "Staff",
      columns: ["full_name"],
      trim: true,
    }).workbook;

    const split = applyOperation(wb, {
      op: "split",
      sheet: "Staff",
      column: "full_name",
      separator: " ",
      newColumns: ["first_name", "last_name"],
    });
    expect(split.workbook.sheets[0].rows[0].slice(-2)).toEqual(["alice", "smith"]);

    const merged = applyOperation(split.workbook, {
      op: "merge",
      sheet: "Staff",
      columns: ["employee_id", "dept"],
      separator: " - ",
      newColumn: "label",
    });
    expect(merged.workbook.sheets[0].rows[0].at(-1)).toBe("E01 - ops");
    // Blank dept is skipped cleanly
    expect(merged.workbook.sheets[0].rows[3].at(-1)).toBe("E03");
  });

  it("fills blanks with constant, forward, and backward modes", () => {
    const wb = sampleWorkbook();
    const constant = applyOperation(wb, {
      op: "fill",
      sheet: "Staff",
      column: "dept",
      mode: "constant",
      value: "unassigned",
      onlyBlanks: true,
    });
    expect(constant.workbook.sheets[0].rows[3][2]).toBe("unassigned");
    expect(constant.workbook.sheets[0].rows[0][2]).toBe("ops");

    const forward = applyOperation(wb, {
      op: "fill",
      sheet: "Staff",
      column: "dept",
      mode: "forward",
    });
    expect(forward.workbook.sheets[0].rows[3][2]).toBe("ops");

    const backward = applyOperation(wb, {
      op: "fill",
      sheet: "Staff",
      column: "bonus",
      mode: "backward",
    });
    expect(backward.workbook.sheets[0].rows[1][5]).toBe(100);
  });

  it("adds and safely evaluates Excel-style formulas", () => {
    const wb = sampleWorkbook();
    const { workbook, result } = applyOperation(wb, {
      op: "add_formula",
      sheet: "Staff",
      column: "total_comp",
      template: "={salary}+{bonus}",
    });
    expect(result.warnings).toEqual([]);
    const sheet = workbook.sheets[0];
    const totalCol = sheet.columns.indexOf("total_comp");
    expect(sheet.rows[0][totalCol]).toBe(1100);
    // Blank bonus evaluates as 0 in Excel addition
    expect(sheet.rows[1][totalCol]).toBe(2000);
    expect(sheet.formulas?.[`0:${totalCol}`]).toBe("=D2+F2");

    // Safe error reporting
    expect(evaluateFormulaOnSheet(sheet, "=1/0")).toBe("#DIV/0!");
    expect(evaluateFormulaOnSheet(sheet, "=UNKNOWNFN(1)")).toBe("#NAME?");
    expect(evaluateFormulaOnSheet(sheet, "=SUM(D2:D6)")).toBe(8000);
    expect(evaluateFormulaOnSheet(sheet, '=IF(D2>=2000,"High","Low")')).toBe("Low");
  });

  it("performs lookups leaving unmatched rows blank", () => {
    const wb = sampleWorkbook();
    const { workbook, result } = applyOperation(wb, {
      op: "lookup",
      sheet: "Staff",
      sourceSheet: "Depts",
      key: "dept",
      columnsToBring: ["manager"],
    });
    const managerIdx = workbook.sheets[0].columns.indexOf("manager");
    expect(workbook.sheets[0].rows[0][managerIdx]).toBe("VP Ops");
    expect(workbook.sheets[0].rows[1][managerIdx]).toBe("CFO");
    expect(workbook.sheets[0].rows[3][managerIdx]).toBeNull();
    expect(result.warnings.some((w) => w.includes("no match"))).toBe(true);
  });

  it("creates accurate group_summary and create_sheet tabs", () => {
    const wb = sampleWorkbook();
    const grouped = applyOperation(wb, {
      op: "group_summary",
      sheet: "Staff",
      groupColumns: ["dept"],
      measures: [
        { agg: "count", as: "headcount" },
        { column: "salary", agg: "sum", as: "total_salary" },
        { column: "salary", agg: "avg", as: "avg_salary" },
      ],
      newSheetName: "DeptSummary",
    });

    const summary = grouped.workbook.sheets.find((s) => s.name === "DeptSummary");
    expect(summary).toBeDefined();
    expect(summary?.columns).toEqual(["dept", "headcount", "total_salary", "avg_salary"]);
    const opsRow = summary?.rows.find((r) => r[0] === "ops");
    expect(opsRow).toEqual(["ops", 3, 4500, 1500]);

    const created = applyOperation(grouped.workbook, {
      op: "create_sheet",
      name: "Notes",
      columns: ["Topic", "Owner"],
      rows: [["Pilot", "Alice"]],
    });
    expect(created.workbook.sheets.some((s) => s.name === "Notes")).toBe(true);

    const validation = validateWorkbook(created.workbook);
    expect(validation[0].rowCount).toBe(5);
    expect(validation[0].numericTotals.salary).toBe(8000);
    expect(validation[0].blankCounts.dept).toBe(1);
  });
});
