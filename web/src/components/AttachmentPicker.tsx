"use client";

export const PROMPT_ATTACHMENT_ACCEPT =
  ".xlsx,.csv,.pdf,.docx,.txt,.md,.json,.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Paperclip attachment picker for prompt inputs: pick multiple files
 * (spreadsheets, documents, images, videos ≤20 MB), see chips, remove any.
 * Upload itself happens on submit via uploadAttachments() in lib/api.
 */
export function AttachmentPicker({
  files,
  onChange,
  disabled,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <label
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f5f55] transition hover:border-[#1f8f6a] hover:text-[#167557] ${
          disabled ? "pointer-events-none opacity-50" : ""
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
        Attach files
        <input
          type="file"
          multiple
          accept={PROMPT_ATTACHMENT_ACCEPT}
          className="sr-only"
          disabled={disabled}
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            if (picked.length > 0) {
              const merged = [...files];
              for (const f of picked) {
                if (!merged.some((x) => x.name === f.name && x.size === f.size)) merged.push(f);
              }
              onChange(merged.slice(0, 10));
            }
            e.target.value = "";
          }}
        />
      </label>
      <span className="ml-2 text-[11px] text-[#7a948b]">
        Excel, PDF, Word, text, JSON, images, videos (≤20 MB)
      </span>

      {files.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {files.map((f, i) => (
            <li
              key={`${f.name}-${f.size}-${i}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#bfe5d4] bg-[#e7f5ef] py-1 pl-3 pr-1.5 text-xs font-medium text-[#145944]"
            >
              <span className="max-w-[180px] truncate">{f.name}</span>
              <span className="text-[#6a857c]">{formatSize(f.size)}</span>
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                disabled={disabled}
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[#167557] transition hover:bg-white"
              >
                <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
