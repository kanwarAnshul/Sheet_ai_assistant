"use client";

import { useMemo } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import type { CellValue } from "@sheetagent/shared";

interface SheetPreviewTableProps {
  columns: string[];
  rows: CellValue[][];
  rowOffset: number;
}

export function SheetPreviewTable({
  columns,
  rows,
  rowOffset,
}: SheetPreviewTableProps) {
  const tableColumns = useMemo<ColumnDef<CellValue[]>[]>(() => {
    const indexCol: ColumnDef<CellValue[]> = {
      id: "__row_number",
      header: "#",
      cell: ({ row }) => (
        <span className="font-mono text-xs text-[#8aa39a]">
          {rowOffset + row.index + 1}
        </span>
      ),
    };

    const dataCols: ColumnDef<CellValue[]>[] = columns.map((col, colIndex) => ({
      id: `col_${colIndex}`,
      header: col,
      cell: ({ row }) => {
        const value = row.original[colIndex];
        if (value === null || value === undefined || value === "") {
          return <span className="text-xs italic text-[#9bb5aa]">blank</span>;
        }
        return <span className="whitespace-nowrap text-[#29443c]">{String(value)}</span>;
      },
    }));

    return [indexCol, ...dataCols];
  }, [columns, rowOffset]);

  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
  });

  if (columns.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[#cfe0d8] bg-white p-10 text-center text-sm text-[#6a857c]">
        This sheet has no columns or rows yet.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-[#dbeae3] bg-white shadow-sm">
      <table className="min-w-full divide-y divide-[#e3ece8] text-left text-sm">
        <thead className="bg-[#f6faf8]">
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <th
                  key={header.id}
                  className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-[#567268]"
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-[#edf2ef] bg-white">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={tableColumns.length}
                className="px-4 py-8 text-center text-sm text-[#6a857c]"
              >
                No data rows on this sheet yet.
              </td>
            </tr>
          ) : (
            table.getRowModel().rows.map((row) => (
              <tr key={row.id} className="hover:bg-[#f6fbf8]/70">
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-3 py-2">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
