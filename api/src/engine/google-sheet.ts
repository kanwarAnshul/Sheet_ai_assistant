import { HttpError } from "../lib/errors";

export interface GoogleSheetRef {
  spreadsheetId: string;
  gid?: string;
  sheet?: string;
}

export interface ImportedGoogleSheet {
  buffer: Buffer;
  /** Suggested filename from Google's Content-Disposition header (already decoded). */
  suggestedName?: string;
  format: ".xlsx" | ".csv";
}

const SPREADSHEET_ID_RE = /^[A-Za-z0-9_-]{20,100}$/;
const SHEET_PATH_RE =
  /(?:^|\/)(?:u\/\d+\/)?spreadsheets(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]{20,100})(?:[/?#]|$)/;
/** Only Google's docs host and its file-download CDN are allowed as redirect targets. */
const REDIRECT_HOST_RE = /^docs\.google\.com$|^[a-z0-9-]+\.googleusercontent\.com$/i;

const NOT_PUBLIC_MESSAGE =
  "This Google Sheet is not publicly accessible. In Google Sheets, click Share → " +
  "‘Anyone with the link’ → Viewer, then paste the link again.";
const INVALID_URL_MESSAGE =
  "Enter a valid Google Sheets link, e.g. https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit";

/**
 * Parse a Google Sheets link into a spreadsheet ID and optional tab pointer.
 * Only docs.google.com URLs are accepted; the export URL is built server-side
 * so user input can never control the fetch host (SSRF-safe).
 */
export function parseGoogleSheetUrl(raw: string): GoogleSheetRef {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new HttpError(400, INVALID_URL_MESSAGE, "INVALID_GOOGLE_SHEET_URL");
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new HttpError(400, INVALID_URL_MESSAGE, "INVALID_GOOGLE_SHEET_URL");
  }

  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "docs.google.com") {
    throw new HttpError(400, INVALID_URL_MESSAGE, "INVALID_GOOGLE_SHEET_URL");
  }

  const match = SHEET_PATH_RE.exec(url.pathname);
  const spreadsheetId = match?.[1];
  if (!spreadsheetId || !SPREADSHEET_ID_RE.test(spreadsheetId)) {
    throw new HttpError(400, INVALID_URL_MESSAGE, "INVALID_GOOGLE_SHEET_URL");
  }

  const hashGid = /(?:^|&)gid=(\d+)/.exec(url.hash.replace(/^#/, ""))?.[1];
  const gid = url.searchParams.get("gid") ?? hashGid;
  if (gid && !/^\d+$/.test(gid)) {
    throw new HttpError(400, INVALID_URL_MESSAGE, "INVALID_GOOGLE_SHEET_URL");
  }

  return {
    spreadsheetId,
    ...(gid ? { gid } : {}),
    ...(url.searchParams.get("sheet") ? { sheet: url.searchParams.get("sheet")! } : {}),
  };
}

export function getSuggestionFromDisposition(header: string | null): string | undefined {
  if (!header) return undefined;
  const extended = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(header)?.[1];
  if (extended) {
    try {
      return decodeURIComponent(extended.trim().replace(/^"|"$/g, ""));
    } catch {
      // fall through to the plain filename
    }
  }
  const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i.exec(header);
  return (plain?.[1] ?? plain?.[2])?.trim() || undefined;
}

function looksLikeHtml(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 256).toString("utf8").trimStart().toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html") || head.startsWith("<head");
}

async function fetchAllowlisted(
  startUrl: string,
  maxBytes: number,
  timeoutMs: number
): Promise<{ buffer: Buffer; disposition: string | null; contentType: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let current = startUrl;
    let res: Response;

    for (let hop = 0; hop < 4; hop += 1) {
      try {
        res = await fetch(current, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
        });
      } catch (err) {
        if (controller.signal.aborted) {
          throw new HttpError(
            504,
            "Google Sheets took too long to respond. Please try again.",
            "GOOGLE_SHEET_TIMEOUT"
          );
        }
        throw new HttpError(
          502,
          `Could not reach Google Sheets: ${err instanceof Error ? err.message : "network error"}`,
          "GOOGLE_SHEET_FETCH_FAILED"
        );
      }

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get("location");
        if (!location) {
          throw new HttpError(502, "Google Sheets returned an invalid redirect.", "GOOGLE_SHEET_FETCH_FAILED");
        }
        const next = new URL(location, current);
        if (next.hostname.toLowerCase() === "accounts.google.com") {
          throw new HttpError(403, NOT_PUBLIC_MESSAGE, "GOOGLE_SHEET_NOT_PUBLIC");
        }
        if (next.protocol !== "https:" || !REDIRECT_HOST_RE.test(next.hostname)) {
          throw new HttpError(
            502,
            "Google Sheets redirected to an untrusted host; import cancelled.",
            "GOOGLE_SHEET_FETCH_FAILED"
          );
        }
        current = next.toString();
        continue;
      }

      if (res.status === 401 || res.status === 403) {
        throw new HttpError(403, NOT_PUBLIC_MESSAGE, "GOOGLE_SHEET_NOT_PUBLIC");
      }
      if (res.status === 404) {
        throw new HttpError(
          404,
          "Google Sheet not found. Check the link and make sure it is shared publicly.",
          "GOOGLE_SHEET_NOT_FOUND"
        );
      }
      if (!res.ok) {
        throw new HttpError(
          502,
          `Google Sheets returned status ${res.status}. Please try again.`,
          "GOOGLE_SHEET_FETCH_FAILED"
        );
      }

      const contentType = res.headers.get("content-type") || "";
      if (contentType.toLowerCase().includes("text/html")) {
        throw new HttpError(403, NOT_PUBLIC_MESSAGE, "GOOGLE_SHEET_NOT_PUBLIC");
      }

      const chunks: Buffer[] = [];
      let total = 0;
      if (res.body) {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          total += chunk.byteLength;
          if (total > maxBytes) {
            await res.body.cancel().catch(() => undefined);
            const limitMb = Math.round(maxBytes / (1024 * 1024));
            throw new HttpError(
              413,
              `Google Sheet exceeds the ${limitMb} MB size limit.`,
              "FILE_TOO_LARGE"
            );
          }
          chunks.push(Buffer.from(chunk));
        }
      } else {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > maxBytes) {
          const limitMb = Math.round(maxBytes / (1024 * 1024));
          throw new HttpError(
            413,
            `Google Sheet exceeds the ${limitMb} MB size limit.`,
            "FILE_TOO_LARGE"
          );
        }
        chunks.push(buf);
      }

      const buffer = Buffer.concat(chunks);
      if (buffer.length === 0) {
        throw new HttpError(400, "The exported Google Sheet is empty.", "EMPTY_FILE");
      }
      if (looksLikeHtml(buffer)) {
        throw new HttpError(403, NOT_PUBLIC_MESSAGE, "GOOGLE_SHEET_NOT_PUBLIC");
      }

      return {
        buffer,
        disposition: res.headers.get("content-disposition"),
        contentType,
      };
    }

    throw new HttpError(502, "Too many redirects from Google Sheets.", "GOOGLE_SHEET_FETCH_FAILED");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Import a public Google Sheet via Google's official export endpoint.
 * Tries the full-workbook XLSX export first (all tabs) and falls back to a
 * single-tab CSV export for sheets that don't support XLSX export.
 */
export async function fetchGoogleSheet(
  ref: GoogleSheetRef,
  options: { maxBytes: number; timeoutMs?: number }
): Promise<ImportedGoogleSheet> {
  const { spreadsheetId, gid } = ref;
  const maxBytes = options.maxBytes;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const base = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export`;

  let xlsxError: unknown;
  try {
    const result = await fetchAllowlisted(`${base}?format=xlsx`, maxBytes, timeoutMs);
    if (result.buffer[0] === 0x50 && result.buffer[1] === 0x4b) {
      return {
        buffer: result.buffer,
        suggestedName: getSuggestionFromDisposition(result.disposition),
        format: ".xlsx",
      };
    }
    xlsxError = new HttpError(403, NOT_PUBLIC_MESSAGE, "GOOGLE_SHEET_NOT_PUBLIC");
  } catch (err) {
    if (err instanceof HttpError && (err.status === 413 || err.status === 400)) throw err;
    xlsxError = err;
  }

  try {
    const csvUrl = `${base}?format=csv&gid=${gid ?? "0"}`;
    const result = await fetchAllowlisted(csvUrl, maxBytes, timeoutMs);
    const dispositionName = getSuggestionFromDisposition(result.disposition);
    return {
      buffer: result.buffer,
      suggestedName: dispositionName,
      format: ".csv",
    };
  } catch (err) {
    if (err instanceof HttpError && (err.status === 413 || err.status === 400)) throw err;
    throw xlsxError ?? err;
  }
}
