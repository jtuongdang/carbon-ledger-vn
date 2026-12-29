/** Returns zero-based page indices in document order, or an invalid range. */
export function selectPrintPages(
  value: string,
  pageCount: number,
): number[] | null {
  if (!value.trim() || !pageCount) return null;
  const pages = new Set<number>();
  for (const item of value.split(",")) {
    const parts = item.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!parts) return null;
    const first = Number(parts[1]);
    const last = Number(parts[2] ?? parts[1]);
    if (first < 1 || last < first || last > pageCount) return null;
    for (let page = first; page <= last; page++) pages.add(page - 1);
  }
  return [...pages].sort((a, b) => a - b);
}
