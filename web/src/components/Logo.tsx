/**
 * SheetAgent logo mark (vector SVG — stays crisp at every size).
 * Dark-green rounded square with a spreadsheet grid; the top-right cell
 * is yellow with a check. Derived from the brand logo artwork.
 * variant "dark"  = green tile, white cells (use on light backgrounds)
 * variant "light" = white tile, green cells (use on dark backgrounds)
 */
const CELLS: Array<{ x: number; y: number; opacity: number }> = [
  { x: 46, y: 28, opacity: 1 },
  { x: 84, y: 28, opacity: 1 },
  // x=122,y=28 is the yellow checked cell, rendered separately
  { x: 46, y: 58, opacity: 1 },
  { x: 84, y: 58, opacity: 0.16 },
  { x: 122, y: 58, opacity: 0.16 },
  { x: 46, y: 88, opacity: 1 },
  { x: 84, y: 88, opacity: 1 },
  { x: 122, y: 88, opacity: 1 },
  { x: 46, y: 118, opacity: 0.16 },
  { x: 84, y: 118, opacity: 0.16 },
  { x: 122, y: 118, opacity: 1 },
  { x: 46, y: 148, opacity: 1 },
  { x: 84, y: 148, opacity: 1 },
  { x: 122, y: 148, opacity: 1 },
];

export function LogoMark({
  className = "h-9 w-9",
  variant = "dark",
}: {
  className?: string;
  variant?: "dark" | "light";
}) {
  const bg = variant === "dark" ? "#0F3D2E" : "#FFFFFF";
  const cell = variant === "dark" ? "#FFFFFF" : "#0F3D2E";
  return (
    <svg
      viewBox="0 0 200 200"
      className={`${className} shrink-0`}
      role="img"
      aria-label="SheetAgent logo"
    >
      <rect width="200" height="200" rx="44" fill={bg} />
      {CELLS.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width="32"
          height="24"
          rx="5"
          fill={cell}
          opacity={c.opacity}
        />
      ))}
      <rect x="122" y="28" width="32" height="24" rx="5" fill="#F5B82E" />
      <path
        d="M131 40l5 5 9-10"
        fill="none"
        stroke="#0F3D2E"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
