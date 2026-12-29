import type { Facility, Client } from "./api";
export function OrgSwitcher({
  clients,
  sites,
  org,
  period,
  choose,
  select,
}: {
  clients: Client[];
  sites: Facility[];
  org: string;
  period: string;
  choose: (id: string) => void;
  select: (id: string) => void;
}) {
  return (
    <>
      <select
        aria-label="Khách hàng"
        title={clients.find((c) => c.id === org)?.name}
        value={org}
        onChange={(e) => choose(e.target.value)}
      >
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <span className="switch-label">Cơ sở và kỳ</span>
      <select
        aria-label="Cơ sở và năm"
        title={sites
          .filter((s) => s.period === period)
          .map(
            (s) =>
              s.name +
              " · " +
              s.start.slice(0, 4) +
              (s.run ? " · Đã khóa" : ""),
          )
          .join("")}
        value={period}
        onChange={(e) => select(e.target.value)}
      >
        {sites.map((s) => (
          <option key={s.period} value={s.period}>
            {s.name} · {s.start.slice(0, 4)} {s.run ? "· Đã khóa" : ""}
          </option>
        ))}
      </select>
    </>
  );
}
