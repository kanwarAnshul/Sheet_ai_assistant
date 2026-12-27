import type { CellValue } from "@sheetagent/shared";
import type { ParsedSheet } from "./import";

const FORMULA_ERRORS = new Set([
  "#DIV/0!",
  "#VALUE!",
  "#REF!",
  "#NAME?",
  "#N/A",
  "#ERROR!",
]);

export function isFormulaError(value: CellValue): boolean {
  return typeof value === "string" && FORMULA_ERRORS.has(value);
}

export function columnIndexToLetter(index: number): string {
  let n = index;
  let result = "";
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function columnLetterToIndex(letters: string): number {
  const upper = letters.toUpperCase();
  let index = 0;
  for (let i = 0; i < upper.length; i += 1) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return index - 1;
}

type TokenType =
  | "number"
  | "string"
  | "bool"
  | "ident"
  | "cell"
  | "op"
  | "lparen"
  | "rparen"
  | "comma"
  | "colon"
  | "eof";

interface Token {
  type: TokenType;
  value: string;
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "lparen", value: ch });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", value: ch });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma", value: ch });
      i += 1;
      continue;
    }
    if (ch === ":") {
      tokens.push({ type: "colon", value: ch });
      i += 1;
      continue;
    }

    const twoChar = expr.slice(i, i + 2);
    if (twoChar === "<=" || twoChar === ">=" || twoChar === "<>") {
      tokens.push({ type: "op", value: twoChar });
      i += 2;
      continue;
    }
    if ("+-*/^=<>".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i += 1;
      continue;
    }

    if (ch === '"') {
      i += 1;
      let str = "";
      while (i < expr.length) {
        if (expr[i] === '"' && expr[i + 1] === '"') {
          str += '"';
          i += 2;
          continue;
        }
        if (expr[i] === '"') {
          i += 1;
          break;
        }
        str += expr[i];
        i += 1;
      }
      tokens.push({ type: "string", value: str });
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(expr[i + 1] ?? ""))) {
      let num = "";
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        num += expr[i];
        i += 1;
      }
      tokens.push({ type: "number", value: num });
      continue;
    }

    if (/[$A-Za-z_]/.test(ch)) {
      let raw = "";
      while (i < expr.length && /[$A-Za-z0-9_]/.test(expr[i])) {
        raw += expr[i];
        i += 1;
      }
      const upper = raw.toUpperCase();
      if (upper === "TRUE" || upper === "FALSE") {
        tokens.push({ type: "bool", value: upper });
      } else if (/^\$?[A-Za-z]{1,3}\$?[0-9]+$/.test(raw)) {
        tokens.push({ type: "cell", value: raw.replace(/\$/g, "").toUpperCase() });
      } else {
        tokens.push({ type: "ident", value: upper });
      }
      continue;
    }

    throw new Error("#ERROR!");
  }

  tokens.push({ type: "eof", value: "" });
  return tokens;
}

function toNumber(val: CellValue): number | null {
  if (val === null || val === "") return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "boolean") return val ? 1 : 0;
  const trimmed = val.trim();
  if (trimmed === "") return 0;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function toStrictNumber(val: CellValue): number {
  if (isFormulaError(val)) throw new Error(String(val));
  const num = toNumber(val);
  if (num === null) throw new Error("#VALUE!");
  return num;
}

function flattenArgs(args: Array<CellValue | CellValue[]>): CellValue[] {
  const out: CellValue[] = [];
  for (const arg of args) {
    if (Array.isArray(arg)) {
      out.push(...arg);
    } else {
      out.push(arg);
    }
  }
  return out;
}

function numericValues(args: Array<CellValue | CellValue[]>): number[] {
  const out: number[] = [];
  for (const val of flattenArgs(args)) {
    if (val === null || val === "") continue;
    if (isFormulaError(val)) throw new Error(String(val));
    if (typeof val === "number" && Number.isFinite(val)) {
      out.push(val);
    } else if (typeof val === "string") {
      const parsed = Number(val.trim());
      if (val.trim() !== "" && Number.isFinite(parsed)) {
        out.push(parsed);
      }
    }
  }
  return out;
}

class FormulaEvaluator {
  private readonly tokens: Token[];
  private pos = 0;

  constructor(
    formula: string,
    private readonly sheet: ParsedSheet,
    private readonly resolveCell: (rowIdx: number, colIdx: number) => CellValue
  ) {
    const body = formula.startsWith("=") ? formula.slice(1) : formula;
    this.tokens = tokenize(body);
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: "eof", value: "" };
  }

  private consume(): Token {
    const tok = this.peek();
    this.pos += 1;
    return tok;
  }

  private parseCellRef(ref: string): { rowIdx: number; colIdx: number } {
    const match = /^([A-Z]+)([0-9]+)$/.exec(ref);
    if (!match) throw new Error("#REF!");
    const colIdx = columnLetterToIndex(match[1]);
    // Excel row 1 is header, Excel row 2 is data row index 0
    const rowIdx = Number.parseInt(match[2], 10) - 2;
    if (colIdx < 0 || rowIdx < 0) throw new Error("#REF!");
    return { rowIdx, colIdx };
  }

  public evaluate(): CellValue {
    const result = this.parseComparison();
    if (this.peek().type !== "eof") {
      throw new Error("#ERROR!");
    }
    return Array.isArray(result) ? result[0] ?? null : result;
  }

  private parseComparison(): CellValue | CellValue[] {
    let left = this.parseAdditive();
    while (
      this.peek().type === "op" &&
      ["=", "<>", "<", "<=", ">", ">="].includes(this.peek().value)
    ) {
      const op = this.consume().value;
      const right = this.parseAdditive();
      const lVal = Array.isArray(left) ? left[0] ?? null : left;
      const rVal = Array.isArray(right) ? right[0] ?? null : right;

      if (isFormulaError(lVal)) return lVal;
      if (isFormulaError(rVal)) return rVal;

      const lNum = typeof lVal === "number" ? lVal : Number(lVal);
      const rNum = typeof rVal === "number" ? rVal : Number(rVal);
      const bothNumeric =
        lVal !== null &&
        rVal !== null &&
        lVal !== "" &&
        rVal !== "" &&
        Number.isFinite(lNum) &&
        Number.isFinite(rNum);

      const a = bothNumeric ? lNum : String(lVal ?? "").toLowerCase();
      const b = bothNumeric ? rNum : String(rVal ?? "").toLowerCase();

      switch (op) {
        case "=":
          left = a === b;
          break;
        case "<>":
          left = a !== b;
          break;
        case "<":
          left = a < b;
          break;
        case "<=":
          left = a <= b;
          break;
        case ">":
          left = a > b;
          break;
        case ">=":
          left = a >= b;
          break;
      }
    }
    return left;
  }

  private parseAdditive(): CellValue | CellValue[] {
    let left = this.parseMultiplicative();
    while (this.peek().type === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.consume().value;
      const right = this.parseMultiplicative();
      const l = toStrictNumber(Array.isArray(left) ? left[0] ?? null : left);
      const r = toStrictNumber(Array.isArray(right) ? right[0] ?? null : right);
      left = op === "+" ? l + r : l - r;
    }
    return left;
  }

  private parseMultiplicative(): CellValue | CellValue[] {
    let left = this.parsePower();
    while (this.peek().type === "op" && (this.peek().value === "*" || this.peek().value === "/")) {
      const op = this.consume().value;
      const right = this.parsePower();
      const l = toStrictNumber(Array.isArray(left) ? left[0] ?? null : left);
      const r = toStrictNumber(Array.isArray(right) ? right[0] ?? null : right);
      if (op === "/") {
        if (r === 0) throw new Error("#DIV/0!");
        left = l / r;
      } else {
        left = l * r;
      }
    }
    return left;
  }

  private parsePower(): CellValue | CellValue[] {
    let left = this.parseUnary();
    if (this.peek().type === "op" && this.peek().value === "^") {
      this.consume();
      const right = this.parsePower();
      const l = toStrictNumber(Array.isArray(left) ? left[0] ?? null : left);
      const r = toStrictNumber(Array.isArray(right) ? right[0] ?? null : right);
      left = Math.pow(l, r);
    }
    return left;
  }

  private parseUnary(): CellValue | CellValue[] {
    if (this.peek().type === "op" && this.peek().value === "-") {
      this.consume();
      const val = this.parseUnary();
      return -toStrictNumber(Array.isArray(val) ? val[0] ?? null : val);
    }
    if (this.peek().type === "op" && this.peek().value === "+") {
      this.consume();
      const val = this.parseUnary();
      return toStrictNumber(Array.isArray(val) ? val[0] ?? null : val);
    }
    return this.parsePrimary();
  }

  private parsePrimary(): CellValue | CellValue[] {
    const tok = this.peek();

    if (tok.type === "number") {
      this.consume();
      return Number(tok.value);
    }
    if (tok.type === "string") {
      this.consume();
      return tok.value;
    }
    if (tok.type === "bool") {
      this.consume();
      return tok.value === "TRUE";
    }
    if (tok.type === "lparen") {
      this.consume();
      const value = this.parseComparison();
      if (this.peek().type !== "rparen") throw new Error("#ERROR!");
      this.consume();
      return value;
    }
    if (tok.type === "cell") {
      this.consume();
      const start = this.parseCellRef(tok.value);
      if (this.peek().type === "colon") {
        this.consume();
        const endTok = this.consume();
        if (endTok.type !== "cell") throw new Error("#REF!");
        const end = this.parseCellRef(endTok.value);
        const rMin = Math.min(start.rowIdx, end.rowIdx);
        const rMax = Math.max(start.rowIdx, end.rowIdx);
        const cMin = Math.min(start.colIdx, end.colIdx);
        const cMax = Math.max(start.colIdx, end.colIdx);
        const values: CellValue[] = [];
        for (let r = rMin; r <= rMax; r += 1) {
          for (let c = cMin; c <= cMax; c += 1) {
            if (r >= 0 && r < this.sheet.rows.length && c >= 0 && c < this.sheet.columns.length) {
              values.push(this.resolveCell(r, c));
            }
          }
        }
        return values;
      }
      if (start.rowIdx >= this.sheet.rows.length || start.colIdx >= this.sheet.columns.length) {
        return null;
      }
      return this.resolveCell(start.rowIdx, start.colIdx);
    }
    if (tok.type === "ident") {
      const fnName = this.consume().value;
      if (this.peek().type !== "lparen") {
        throw new Error("#NAME?");
      }
      this.consume();
      const args: Array<CellValue | CellValue[]> = [];
      if (this.peek().type !== "rparen") {
        args.push(this.parseComparison());
        while (this.peek().type === "comma") {
          this.consume();
          args.push(this.parseComparison());
        }
      }
      if (this.peek().type !== "rparen") throw new Error("#ERROR!");
      this.consume();
      return this.callFunction(fnName, args);
    }

    throw new Error("#ERROR!");
  }

  private callFunction(name: string, args: Array<CellValue | CellValue[]>): CellValue {
    switch (name) {
      case "SUM": {
        const nums = numericValues(args);
        return nums.reduce((acc, n) => acc + n, 0);
      }
      case "AVERAGE":
      case "AVG": {
        const nums = numericValues(args);
        if (nums.length === 0) throw new Error("#DIV/0!");
        return nums.reduce((acc, n) => acc + n, 0) / nums.length;
      }
      case "MIN": {
        const nums = numericValues(args);
        return nums.length === 0 ? 0 : Math.min(...nums);
      }
      case "MAX": {
        const nums = numericValues(args);
        return nums.length === 0 ? 0 : Math.max(...nums);
      }
      case "COUNT": {
        return numericValues(args).length;
      }
      case "COUNTA": {
        return flattenArgs(args).filter((v) => v !== null && v !== "").length;
      }
      case "IF": {
        const cond = Array.isArray(args[0]) ? args[0][0] ?? null : args[0] ?? null;
        const whenTrue = Array.isArray(args[1]) ? args[1][0] ?? null : args[1] ?? null;
        const whenFalse = Array.isArray(args[2]) ? args[2][0] ?? null : args[2] ?? false;
        const truthy =
          typeof cond === "boolean"
            ? cond
            : typeof cond === "number"
              ? cond !== 0
              : typeof cond === "string"
                ? cond.toUpperCase() === "TRUE" || (cond !== "" && cond !== "0")
                : false;
        return truthy ? whenTrue : whenFalse;
      }
      case "ROUND": {
        const n = toStrictNumber(Array.isArray(args[0]) ? args[0][0] ?? null : args[0] ?? null);
        const digits =
          args[1] !== undefined
            ? toStrictNumber(Array.isArray(args[1]) ? args[1][0] ?? null : args[1])
            : 0;
        const factor = Math.pow(10, Math.round(digits));
        return Math.round(n * factor) / factor;
      }
      case "ABS": {
        const n = toStrictNumber(Array.isArray(args[0]) ? args[0][0] ?? null : args[0] ?? null);
        return Math.abs(n);
      }
      case "CONCAT":
      case "CONCATENATE": {
        return flattenArgs(args)
          .map((v) => (v === null ? "" : String(v)))
          .join("");
      }
      case "UPPER": {
        const v = Array.isArray(args[0]) ? args[0][0] ?? null : args[0] ?? null;
        return v === null ? "" : String(v).toUpperCase();
      }
      case "LOWER": {
        const v = Array.isArray(args[0]) ? args[0][0] ?? null : args[0] ?? null;
        return v === null ? "" : String(v).toLowerCase();
      }
      case "TRIM": {
        const v = Array.isArray(args[0]) ? args[0][0] ?? null : args[0] ?? null;
        return v === null ? "" : String(v).trim().replace(/\s+/g, " ");
      }
      case "LEN": {
        const v = Array.isArray(args[0]) ? args[0][0] ?? null : args[0] ?? null;
        return v === null ? 0 : String(v).length;
      }
      default:
        throw new Error("#NAME?");
    }
  }
}

export function evaluateFormulaOnSheet(
  sheet: ParsedSheet,
  formula: string,
  visiting = new Set<string>()
): CellValue {
  const resolveCell = (rowIdx: number, colIdx: number): CellValue => {
    const key = `${rowIdx}:${colIdx}`;
    const nestedFormula = sheet.formulas?.[key];
    if (nestedFormula) {
      if (visiting.has(key)) throw new Error("#REF!");
      visiting.add(key);
      try {
        return evaluateFormulaOnSheet(sheet, nestedFormula, visiting);
      } finally {
        visiting.delete(key);
      }
    }
    return sheet.rows[rowIdx]?.[colIdx] ?? null;
  };

  try {
    return new FormulaEvaluator(formula, sheet, resolveCell).evaluate();
  } catch (err) {
    if (err instanceof Error && FORMULA_ERRORS.has(err.message)) {
      return err.message;
    }
    return "#ERROR!";
  }
}

export function evaluateSheetFormulasInPlace(sheet: ParsedSheet): {
  formulaCount: number;
  errorCount: number;
} {
  if (!sheet.formulas) return { formulaCount: 0, errorCount: 0 };
  let formulaCount = 0;
  let errorCount = 0;

  for (const [key, formula] of Object.entries(sheet.formulas)) {
    const [rStr, cStr] = key.split(":");
    const rowIdx = Number.parseInt(rStr, 10);
    const colIdx = Number.parseInt(cStr, 10);
    if (!sheet.rows[rowIdx]) continue;
    formulaCount += 1;
    const value = evaluateFormulaOnSheet(sheet, formula, new Set([key]));
    if (isFormulaError(value)) {
      errorCount += 1;
    }
    sheet.rows[rowIdx][colIdx] = value;
  }

  return { formulaCount, errorCount };
}

/**
 * Expand a formula template like `=Price * Qty` or `={Price}*{Qty}` or `=SUM(A{row}:B{row})`
 * into an Excel formula string for a given 0-based data row index.
 */
export function expandFormulaTemplate(
  template: string,
  columns: string[],
  dataRowIndex: number
): string {
  const excelRow = dataRowIndex + 2; // row 1 is header
  let expr = template.trim();
  if (!expr.startsWith("=")) {
    expr = `=${expr}`;
  }

  // Replace {row} with Excel row number
  expr = expr.replace(/\{row\}/gi, String(excelRow));

  // Replace {Column Name} placeholders with cell ref e.g. B2
  expr = expr.replace(/\{([^}]+)\}/g, (_match, rawCol: string) => {
    const colName = rawCol.trim();
    const idx = columns.findIndex((c) => c.toLowerCase() === colName.toLowerCase());
    if (idx === -1) {
      throw new Error(`Column "${colName}" not found in formula template.`);
    }
    return `${columnIndexToLetter(idx)}${excelRow}`;
  });

  return expr;
}
