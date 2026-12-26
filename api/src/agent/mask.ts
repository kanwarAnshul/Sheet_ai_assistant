import type { CellValue } from "@sheetagent/shared";

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d[\d\s\-()]{6,}\d)/g;
const LONG_DIGITS_RE = /\b\d{6,}\b/g;

/**
 * Mask personal/identifying values before sending sample cells to a hosted AI model.
 * Keeps value shape recognizable while redacting emails, phone numbers, and long numeric IDs.
 */
export function maskValueForHostedModel(value: CellValue): CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    const abs = Math.abs(Math.trunc(value));
    if (String(abs).length >= 6) {
      return "[REDACTED_ID]";
    }
    return value;
  }

  let masked = value;
  masked = masked.replace(EMAIL_RE, (email) => {
    const at = email.indexOf("@");
    const domain = at >= 0 ? email.slice(at + 1) : "***";
    return `***@${domain}`;
  });
  masked = masked.replace(PHONE_RE, "[REDACTED_PHONE]");
  masked = masked.replace(LONG_DIGITS_RE, "[REDACTED_ID]");
  return masked;
}

export function maskSampleValues(
  values: CellValue[],
  isHostedProvider: boolean
): CellValue[] {
  if (!isHostedProvider) return values;
  return values.map(maskValueForHostedModel);
}
