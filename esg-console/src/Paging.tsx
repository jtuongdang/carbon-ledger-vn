import { useCallback, useState, type ReactNode } from "react";
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import "./paging.css";

// The viewport flexes between the fixed toolbar and pager. Hidden Activity
// panes keep their last useful measurement until they become visible.
export function useCapacity(rowHeight = 32, heading = 32) {
  const [size, setSize] = useState(8);
  const measure = useCallback(
    (box: HTMLElement | null) => {
      if (!box) return;
      function fit() {
        if (box?.clientHeight)
          setSize(
            Math.max(1, Math.floor((box.clientHeight - heading) / rowHeight)),
          );
      }
      fit();
      const observer = new ResizeObserver(fit);
      observer.observe(box);
      return () => observer.disconnect();
    },
    [rowHeight, heading],
  );
  return { size, measure };
}
export function pagination(count: number, size: number, offset: number) {
  const pages = Math.max(1, Math.ceil(count / size));
  const page = Math.min(pages - 1, Math.max(0, Math.floor(offset / size)));
  return {
    count,
    size,
    pages,
    page,
    start: page * size,
    end: Math.min(count, (page + 1) * size),
  };
}
export function Pager({
  range: r,
  go,
  compact = false,
  children,
}: {
  range: ReturnType<typeof pagination>;
  go: (offset: number) => void;
  compact?: boolean;
  children?: ReactNode;
}) {
  const first = r.page === 0,
    last = r.page === r.pages - 1;
  return (
    <div
      className={"page-bar" + (compact ? " compact" : "")}
      role="group"
      aria-label="Chuyển trang"
    >
      {children}
      {!compact && (
        <span className="page-count">
          {r.count ? (
            <>
              <b>
                {r.start + 1}–{r.end}
              </b>{" "}
              / {r.count} dòng
            </>
          ) : (
            "0 dòng"
          )}
        </span>
      )}
      {!compact && (
        <button
          type="button"
          aria-label="Trang đầu"
          title="Trang đầu"
          disabled={first}
          onClick={() => go(0)}
        >
          <ChevronFirst size={16} />
        </button>
      )}
      <button
        type="button"
        aria-label="Trang trước"
        title="Trang trước"
        disabled={first}
        onClick={() => go(r.start - r.size)}
      >
        <ChevronLeft size={16} />
      </button>
      <label>
        {!compact && "Trang"}
        <input
          key={r.page}
          aria-label="Số trang"
          inputMode="numeric"
          defaultValue={r.page + 1}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            const value = Number(e.currentTarget.value);
            if (Number.isInteger(value) && value > 0 && value <= r.pages)
              go((value - 1) * r.size);
            else e.currentTarget.value = String(r.page + 1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.value = String(r.page + 1);
            if (e.key === "Enter" || e.key === "Escape") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />{" "}
        / {r.pages}
      </label>
      <button
        type="button"
        aria-label="Trang sau"
        title="Trang sau"
        disabled={last}
        onClick={() => go(r.end)}
      >
        <ChevronRight size={16} />
      </button>
      {!compact && (
        <button
          type="button"
          aria-label="Trang cuối"
          title="Trang cuối"
          disabled={last}
          onClick={() => go((r.pages - 1) * r.size)}
        >
          <ChevronLast size={16} />
        </button>
      )}
    </div>
  );
}
