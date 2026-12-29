import { useState, useRef } from "react";
import { Users } from "lucide-react";
import { request, type Context } from "./api";
import { Company } from "./Business";
const kinds: Record<string, string> = {
  AREA: "Khu vực",
  METER: "Công tơ",
  VEHICLE: "Phương tiện",
  MACHINE: "Thiết bị",
};
type Item = {
  id: string;
  login: string;
  disabled: boolean;
  paired: boolean;
  active: boolean;
  code: string;
  title: string;
  responsible: string;
  kind: string;
};
export function Manage({ base, site, user, notify }: Context) {
  const dialog = useRef<HTMLDialogElement>(null),
    [mode, change] = useState("team"),
    [list, set] = useState<Item[]>([]),
    [msg, warn] = useState(""),
    [busy, wait] = useState(false);
  const [chosen, select] = useState<{ item: Item; action: string }>();
  const team = mode === "team";
  const path = (tab: string) =>
    tab === "team" ? "/team" : "/facilities/" + site.id + "/equipment";
  async function load(tab: string) {
    change(tab);
    set([]);
    select(undefined);
    warn("");
    wait(true);
    try {
      set(await request(base + path(tab)));
    } catch {
      warn("Không tải được danh sách.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        id="management"
        onClick={() => {
          dialog.current?.showModal();
          load("team");
        }}
      >
        <Users size={16} />
        Quản lý
      </button>
      <dialog ref={dialog} className="management">
        <div className="bar">
          <b>Quản lý · {site.name}</b>
          <button onClick={() => dialog.current?.close()}>Đóng</button>
        </div>
        <div className="bar">
          {[
            ["team", "Nhân viên nhập liệu"],
            ["assets", "Thiết bị và khu vực"],
          ].map(([t, n]) => (
            <button
              key={t}
              disabled={busy}
              className={mode === t ? "primary" : ""}
              onClick={() => load(t)}
            >
              {n}
            </button>
          ))}
          <Company base={base} user={user} strong addSite />
        </div>
        <div className="panel">
          <table>
            <thead>
              <tr>
                {(team
                  ? ["Tài khoản", "Xác thực", "Trạng thái", "Thao tác"]
                  : ["Mã", "Tên", "Nhóm", "Phụ trách", "Thao tác"]
                ).map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((item) => {
                const active = team ? !item.disabled : item.active;
                return (
                  <tr key={item.id}>
                    {team ? (
                      <>
                        <td>{item.login}</td>
                        <td>{item.paired ? "Đã ghép" : "Chờ ghép"}</td>
                        <td>{active ? "Đang dùng" : "Đã khóa"}</td>
                      </>
                    ) : (
                      <>
                        <td>{item.code}</td>
                        <td>{item.title}</td>
                        <td>{kinds[item.kind]}</td>
                        <td>{item.responsible}</td>
                      </>
                    )}
                    <td>
                      <button
                        onClick={() =>
                          select({
                            item,
                            action: active ? "DISABLE" : "ENABLE",
                          })
                        }
                      >
                        {active ? "Khóa" : "Mở lại"}
                      </button>{" "}
                      {team && (
                        <button
                          onClick={() => select({ item, action: "RESET" })}
                        >
                          Đặt lại MFA
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!busy && !list.length && <p>Chưa có bản ghi.</p>}
        </div>
        <form
          key={mode + (chosen?.action || "") + (chosen?.item.id || "")}
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = Object.fromEntries(new FormData(form));
            wait(true);
            warn("");
            try {
              await request(
                base +
                  (chosen
                    ? (team ? "/team/" : "/equipment/") + chosen.item.id
                    : path(mode)),
                { ...data, action: chosen?.action },
              );
              form.reset();
              await load(mode);
              notify("Đã lưu thay đổi.");
            } catch {
              warn(
                "Không lưu được. Kiểm tra mã, tài khoản trùng và quyền truy cập.",
              );
            } finally {
              wait(false);
            }
          }}
        >
          <b>
            {chosen
              ? (chosen.action === "RESET"
                  ? "Đổi mật khẩu tạm và yêu cầu ghép lại MFA"
                  : chosen.action === "DISABLE"
                    ? "Khóa"
                    : "Mở lại") +
                " · " +
                (chosen.item.login || chosen.item.title)
              : team
                ? "Thêm nhân viên cho doanh nghiệp"
                : "Đăng ký tại cơ sở"}
          </b>
          <div className="pair">
            {chosen ? (
              <label>
                Lý do
                <input name="reason" required maxLength={300} />
              </label>
            ) : team ? (
              <label>
                Tài khoản
                <input
                  name="login"
                  pattern="[a-z][a-z0-9._\-]{3,47}"
                  minLength={4}
                  maxLength={48}
                  required
                />
              </label>
            ) : (
              <>
                <label>
                  Mã
                  <input required name="code" maxLength={32} />
                </label>
                <label>
                  Tên
                  <input required name="title" />
                </label>
                <label>
                  Nhóm
                  <select name="kind">
                    {Object.entries(kinds).map(([k, n]) => (
                      <option key={k} value={k}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Người phụ trách
                  <input required name="responsible" />
                </label>
              </>
            )}
            {team && (!chosen || chosen.action === "RESET") && (
              <label>
                Mật khẩu tạm · 15–128 ký tự
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  maxLength={128}
                  name="password"
                />
              </label>
            )}
          </div>
          {msg && <p role="alert">{msg}</p>}
          <div className="actions">
            {chosen && (
              <button type="button" onClick={() => select(undefined)}>
                Hủy
              </button>
            )}
            <button className="primary" disabled={busy}>
              Lưu thay đổi
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
