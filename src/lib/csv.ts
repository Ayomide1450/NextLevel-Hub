// Minimal, dependency-free CSV serializer — quotes any field containing a
// comma, quote, or newline, and escapes embedded quotes by doubling them
// (the standard CSV escaping rule), so exported data with commas or user-
// typed text never corrupts the column structure downstream in Excel/Sheets.
export function toCsv(rows: Record<string, string | number | null | undefined>[], columns: string[]): string {
  const escape = (value: string | number | null | undefined): string => {
    const str = value === null || value === undefined ? "" : String(value);
    if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };

  const header = columns.map(escape).join(",");
  const lines = rows.map((row) => columns.map((col) => escape(row[col])).join(","));
  return [header, ...lines].join("\r\n");
}

export function csvResponse(filename: string, csv: string): Response {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
