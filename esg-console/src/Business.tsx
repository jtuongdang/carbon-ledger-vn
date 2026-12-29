import { useRef, useState } from "react";
import { ShieldCheck, BookOpen, Building2, Plus } from "lucide-react";
import { request, type Facility } from "./api";
import { discardSupplement } from "./pending";

export const sourceName: Record<string, string> = {
  GRID: "Điện lưới",
  R32: "R32 thất thoát",
  R134A: "R134a thất thoát",
  R410A: "R410A thất thoát",
  FREIGHT: "Vận tải thuê ngoài",
  DO: "DO cố định",
  DO_ROAD: "DO đường bộ",
  LPG: "LPG cố định",
  FO: "Dầu FO cố định",
  ANTHRACITE: "Than antraxit",
  NG: "Khí tự nhiên cố định",
  PETROL_ROAD: "Xăng đường bộ",
  LPG_ROAD: "LPG đường bộ",
  NG_ROAD: "Khí tự nhiên đường bộ",
};
const messages: Record<string, string> = {
  FREIGHT_REQUIRED: "Nhập hệ số vận tải và nguồn tham chiếu cụ thể.",
  BAD_PASSWORD: "Sai mật khẩu hiện tại.",
  INVALID_OTP: "Mã sai, hết hạn hoặc đã sử dụng. Hãy đợi mã mới.",
  PASSWORD_LENGTH: "Mật khẩu cần từ 15 đến 128 ký tự.",
  PASSWORD_UNCHANGED: "Hãy đặt mật khẩu mới khác mật khẩu cũ.",
  TOO_MANY_ATTEMPTS: "Đã vượt giới hạn. Thử lại sau 2 phút.",
  SETUP_EXPIRED: "Phiên ghép mã hết hạn. Hãy đóng rồi mở lại.",
  CONFLICT: "Mã số thuế, tài khoản hoặc kỳ đã tồn tại.",
  INVALID_OPERATOR: "Tài khoản cần 4–48 ký tự, bắt đầu bằng chữ cái.",
  INVALID_PROFILE: "Kiểm tra lại thông tin doanh nghiệp.",
  INVALID_SOURCES: "Cần chọn nguồn phát thải.",
  GRID_YEAR: "Chọn năm hệ số không muộn hơn kỳ kiểm kê.",
  GRID_BASIS_REQUIRED: "Cần ghi căn cứ sử dụng hệ số thay thế.",
  MFA_REQUIRED:
    "Hãy bật xác thực hai bước trong Bảo mật trước khi mở hồ sơ doanh nghiệp.",
};
function error(e: unknown) {
  return e instanceof Error ? messages[e.message] || e.message : "Lỗi kết nối";
}
export function Security({ strong, name }: { strong: boolean; name: string }) {
  const popup = useRef<HTMLDialogElement>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [key, set] = useState(""),
    [warning, warn] = useState(""),
    [busy, wait] = useState(false);
  async function issue(password: string) {
    warn("");
    if (!password) {
      warn("Nhập mật khẩu hiện tại để tạo mã.");
      return;
    }
    if (!window.confirm("Tạo 10 mã mới và vô hiệu hóa toàn bộ mã cũ?")) return;
    wait(true);
    try {
      const result = await request("/security/codes", { password });
      if (popup.current?.open) setCodes(result.codes);
    } catch (e) {
      warn(error(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        id="security"
        type="button"
        onClick={() => {
          set("");
          warn("");
          popup.current?.showModal();
        }}
      >
        <ShieldCheck size={15} color={strong ? "#087751" : "#2763a5"} />
        Bảo mật
      </button>
      <dialog
        className="access"
        ref={popup}
        onClose={() => {
          set("");
          setCodes([]);
          popup.current?.querySelector("form")?.reset();
        }}
      >
        {codes.length > 0 ? (
          <section className="recovery-list">
            <h3>Mã khôi phục tài khoản HSE</h3>
            <p>
              Chép lại và cất riêng khỏi máy. Mỗi mã chỉ dùng một lần cùng mật
              khẩu hoặc OTP. Bộ mã cũ đã hết hiệu lực.
            </p>
            {codes.map((code) => (
              <code key={code}>{code}</code>
            ))}
            <button className="primary" onClick={() => popup.current?.close()}>
              Tôi đã lưu mã
            </button>
          </section>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.currentTarget));
              wait(true);
              warn("");
              try {
                if (!key && !strong) {
                  const r = await request("/security/start", {
                    password: data.password,
                  });
                  set(r.secret);
                } else {
                  if (data.newPassword !== data.repeat) {
                    warn("Mật khẩu nhập lại chưa khớp.");
                    return;
                  }
                  if (!discardSupplement()) return;
                  await request(
                    strong ? "/security/password" : "/security/confirm",
                    {
                      password: data.password,
                      code: data.code,
                      newPassword: data.newPassword,
                    },
                  );
                  location.reload();
                }
              } catch (e) {
                warn(error(e));
              } finally {
                wait(false);
              }
            }}
          >
            <h3>
              {strong
                ? "Đổi mật khẩu · Đã bật xác thực hai bước"
                : "Bật xác thực hai bước"}{" "}
              · {name}
            </h3>
            <label>
              Mật khẩu hiện tại
              <input
                type="password"
                required
                autoComplete="current-password"
                name="password"
              />
            </label>
            {strong && name === "hse" && (
              <button
                // Not a submit button: Enter in this form must change the password.
                type="button"
                id="issueCodes"
                disabled={busy}
                onClick={(e) => {
                  const field = e.currentTarget.form?.elements.namedItem(
                    "password",
                  ) as HTMLInputElement;
                  void issue(field.value);
                }}
              >
                Tạo bộ mã khôi phục dùng một lần
              </button>
            )}
            {!strong && !key && (
              <p>
                Dùng ứng dụng xác thực TOTP trên điện thoại. Mã ghép chỉ hiện
                trong phiên này. Hãy chuẩn bị bản sao lưu của ứng dụng trước khi
                xác nhận.
              </p>
            )}
            {key && (
              <>
                <p>
                  Thêm khóa sau vào ứng dụng xác thực, chọn mã theo thời gian 30
                  giây. Giữ kín khóa này.
                </p>
                <code className="secret">{key}</code>
                <label>
                  Mã xác thực 6 số
                  <input
                    required
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    name="code"
                  />
                </label>
              </>
            )}
            {(strong || key) && (
              <>
                <label>
                  Mật khẩu mới · 15–128 ký tự
                  <input
                    name="newPassword"
                    required
                    type="password"
                    minLength={15}
                    maxLength={128}
                    autoComplete="new-password"
                  />
                </label>
                <label>
                  Nhập lại mật khẩu
                  <input
                    required
                    name="repeat"
                    type="password"
                    autoComplete="new-password"
                  />
                </label>
                <p>Thao tác sẽ tải lại ứng dụng và đóng các phiên khác.</p>
              </>
            )}
            {warning && (
              <p className="error" role="alert">
                {warning}
              </p>
            )}
            <div className="actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => popup.current?.close()}
              >
                Hủy
              </button>
              <button disabled={busy} className="primary">
                {strong
                  ? "Đổi mật khẩu"
                  : key
                    ? "Xác nhận và bật"
                    : "Tạo khóa ghép"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
type Factor = {
  source: string;
  gas: string;
  year: number;
  value: number;
  citation: string;
  published: string;
  numerator: string;
  denominator: string;
  digest: string;
};
export function References() {
  const popup = useRef<HTMLDialogElement>(null);
  const [search, filter] = useState(""),
    [edition, version] = useState("");
  const [items, set] = useState<Factor[]>([]),
    [warning, warn] = useState("");
  return (
    <>
      <button
        id="references"
        type="button"
        onClick={async () => {
          popup.current?.showModal();
          warn("");
          try {
            const data = await request("/references");
            filter("");
            version(data.edition);
            set(data.items);
          } catch (e) {
            warn(error(e));
          }
        }}
      >
        <BookOpen size={15} />
        Hệ số
      </button>
      <dialog className="wide" ref={popup}>
        <form method="dialog">
          <h3>Danh mục hệ số Việt Nam · {edition} · GWP100 AR5</h3>
          <p>
            Nguồn đốt cố định dùng cho sản xuất và xây dựng. Điện lưới tính
            riêng CO₂. Năm dữ liệu có thể khác năm công bố.
          </p>
          {warning && <p className="error">{warning}</p>}
          <div className="bar">
            <input
              aria-label="Tìm hệ số"
              value={search}
              onChange={(e) => filter(e.target.value)}
              placeholder="Tìm nguồn, khí hoặc căn cứ…"
              style={{ flex: 1 }}
            />
            <b>{items.length} hệ số</b>
          </div>
          <div className="panel">
            <table>
              <thead>
                <tr>
                  {[
                    "Nguồn",
                    "Năm",
                    "Khí",
                    "Hệ số",
                    "Đơn vị",
                    "Căn cứ",
                    "Công bố",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items
                  .filter((f) =>
                    [f.source, sourceName[f.source], f.citation, f.gas, f.year]
                      .join(" ")
                      .toLowerCase()
                      .includes(search.toLowerCase().trim()),
                  )
                  .map((f) => (
                    <tr key={f.digest} title={"SHA-256 bản ghi · " + f.digest}>
                      <td>{sourceName[f.source]}</td>
                      <td>{f.year ?? "—"}</td>
                      <td>{f.gas.replace("2", "₂").replace("4", "₄")}</td>
                      <td className="num">
                        <b>
                          {f.value.toLocaleString("vi-VN", {
                            maximumFractionDigits: 6,
                          })}
                        </b>
                      </td>
                      <td>
                        {f.numerator}/{f.denominator}
                      </td>
                      <td>{f.citation}</td>
                      <td>
                        {f.source.startsWith("R")
                          ? "02/2016"
                          : f.published.split("-").reverse().join("/")}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div className="actions">
            <button className="primary">Đóng</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
export function Company({
  site,
  addSite = false,
  base,
  user,
  strong,
}: {
  site?: Facility;
  addSite?: boolean;
  base: string;
  user: string;
  strong: boolean;
}) {
  const popup = useRef<HTMLDialogElement>(null);
  const [warning, warn] = useState(""),
    [busy, wait] = useState(false);
  const [year, choose] = useState(new Date().getFullYear()),
    [gridYear, set] = useState(""),
    [grid, power] = useState(true);
  const [freight, transport] = useState(false);
  const profile = site?.profile;
  return (
    <>
      <button
        id={addSite ? "new-site" : site ? "new-period" : "company"}
        onClick={() => {
          warn("");
          popup.current?.showModal();
        }}
      >
        {addSite ? (
          <>
            <Plus size={14} />
            Thêm cơ sở
          </>
        ) : site ? (
          <>
            <Plus size={14} />
            Tạo kỳ
          </>
        ) : (
          <>
            <Building2 size={15} />
            Doanh nghiệp mới
          </>
        )}
      </button>
      <dialog
        className="onboard"
        ref={popup}
        onClose={() => {
          popup.current?.querySelector("form")?.reset();
          set("");
          power(true);
          transport(false);
          choose(new Date().getFullYear());
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const values = Object.fromEntries(form);
            if (!discardSupplement()) return;
            const info = {
              ...values,
              freightFactor: freight ? Number(values.freightFactor) : null,
              expected: form.getAll("expected"),
              year,
              gridYear: grid ? Number(gridYear) : null,
            };
            wait(true);
            warn("");
            try {
              const result = addSite
                ? await request(base + "/sites", { ...values, profile: info })
                : site
                  ? await request(
                      base + "/facilities/" + site.id + "/business-periods",
                      info,
                    )
                  : await request("/companies", {
                      ...values,
                      profile: {
                        year,
                        expected: info.expected,
                        freightFactor: info.freightFactor,
                        freightBasis: values.freightBasis,
                        gridYear: info.gridYear,
                        gridReason: values.gridReason,
                        address: values.address,
                        representative: values.representative,
                        boundary: values.boundary,
                        infrastructure: values.infrastructure,
                        registration: values.registration,
                        industry: values.industry,
                        dataSystem: values.dataSystem,
                        sinks: values.sinks,
                      },
                    });
              const org = result.org || base.split("/").at(-1);
              localStorage.setItem("carbon.org." + user, org);
              localStorage.setItem(
                "carbon.period." + user + "." + org,
                result.period,
              );
              location.reload();
            } catch (e) {
              warn(error(e));
            } finally {
              wait(false);
            }
          }}
        >
          <h3>
            {addSite
              ? "Thêm cơ sở sản xuất"
              : site
                ? "Tạo kỳ · " + site.name
                : "Khởi tạo doanh nghiệp · Cơ sở sản xuất"}
          </h3>
          {!strong ? (
            <p className="warn">{messages.MFA_REQUIRED}</p>
          ) : (
            <>
              {addSite ? (
                <div className="pair">
                  <label>
                    Mã cơ sở
                    <input name="code" required maxLength={24} />
                  </label>
                  <label>
                    Tên cơ sở
                    <input name="facility" required maxLength={140} />
                  </label>
                </div>
              ) : (
                !site && (
                  <div className="pair">
                    <label>
                      Tên pháp nhân
                      <input name="companyName" required maxLength={160} />
                    </label>
                    <label>
                      Mã số thuế
                      <input
                        name="tax"
                        required
                        pattern="[0-9]{10}(-?[0-9]{3})?"
                      />
                    </label>
                    <label>
                      Tên cơ sở
                      <input name="facility" required />
                    </label>
                    <label>
                      Tài khoản nhập liệu riêng
                      <input
                        name="operator"
                        required
                        autoComplete="off"
                        minLength={4}
                      />
                    </label>
                    <label>
                      Mật khẩu tạm · từ 15 ký tự
                      <input
                        name="password"
                        type="password"
                        autoComplete="new-password"
                        minLength={15}
                        required
                      />
                    </label>
                    <small>
                      Nhân viên phải đổi mật khẩu và bật xác thực hai bước. HSE
                      duyệt từng dòng.
                    </small>
                  </div>
                )
              )}
              <div className="pair">
                <label>
                  Địa chỉ
                  <input
                    name="address"
                    defaultValue={profile?.address}
                    required
                  />
                </label>
                <label>
                  Người đại diện
                  <input
                    name="representative"
                    defaultValue={profile?.representative}
                    required
                  />
                </label>
                <label>
                  Ranh giới kiểm kê
                  <input
                    name="boundary"
                    defaultValue={profile?.boundary}
                    required
                  />
                </label>
                <label>
                  Hạ tầng và công nghệ
                  <input
                    name="infrastructure"
                    defaultValue={profile?.infrastructure}
                    required
                  />
                </label>
                {(
                  [
                    [
                      "registration",
                      "Giấy phép kinh doanh (số, ngày cấp, nơi cấp)",
                    ],
                    ["industry", "Ngành nghề và hoạt động sản xuất"],
                    ["dataSystem", "Hệ thống đo đạc và quản lý dữ liệu"],
                    ["sinks", "Bể hấp thụ khí nhà kính (nếu có)"],
                  ] as const
                ).map(([field, title]) => (
                  <label key={field}>
                    {title}
                    <input
                      name={field}
                      defaultValue={profile?.[field]}
                      maxLength={600}
                    />
                  </label>
                ))}
              </div>
              <b>Nguồn cần kiểm tra hằng tháng</b>
              <div className="bar">
                {Object.entries(sourceName).map(([code, title]) => (
                  <label key={code}>
                    <input
                      type="checkbox"
                      name="expected"
                      defaultChecked={code === "GRID"}
                      value={code}
                      onChange={(e) => {
                        if (code === "GRID") power(e.target.checked);
                        if (code === "FREIGHT") transport(e.target.checked);
                      }}
                    />
                    {title}
                  </label>
                ))}
              </div>
              <div className="pair">
                <label>
                  Năm kiểm kê
                  <input
                    name="year"
                    type="number"
                    min={2023}
                    max={new Date().getFullYear() + 1}
                    required
                    value={year || ""}
                    onChange={(e) => choose(Number(e.target.value))}
                  />
                </label>
                {grid && (
                  <label>
                    Hệ số điện lưới (tCO₂/MWh)
                    <select
                      name="gridYear"
                      required
                      value={gridYear}
                      onChange={(e) => set(e.target.value)}
                    >
                      <option value="">Chọn năm dữ liệu</option>
                      <option value="2024" disabled={year < 2024}>
                        2024 · 0,6187
                      </option>
                      <option value="2023">2023 · 0,6592</option>
                    </select>
                  </label>
                )}
              </div>
              {freight && (
                <>
                  <div className="pair">
                    <label>
                      Vận tải · kgCO₂e/tấn-km
                      <input
                        type="number"
                        name="freightFactor"
                        min="0.000000000001"
                        step="any"
                        required
                      />
                    </label>
                    <label>
                      Căn cứ và phạm vi áp dụng
                      <input name="freightBasis" minLength={10} required />
                    </label>
                  </div>
                  <small>
                    Hệ số do doanh nghiệp cung cấp cho vận tải thuê ngoài trong
                    kỳ. Chỉ áp dụng khi cùng phương thức và cùng hệ số.
                  </small>
                </>
              )}
              {grid && gridYear && Number(gridYear) !== year && (
                <label className="warn">
                  Dùng hệ số thay thế · Cần ghi căn cứ và giới hạn
                  <input
                    required
                    name="gridReason"
                    minLength={10}
                    maxLength={300}
                  />
                </label>
              )}
              <small>
                Thông tin kỳ sẽ được cố định. Báo cáo dùng để rà soát nội bộ.
                Kiểm tra trước khi lưu.
              </small>
            </>
          )}
          {warning && (
            <p role="alert" className="error">
              {warning}
            </p>
          )}
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => popup.current?.close()}
            >
              Hủy
            </button>
            {strong && (
              <button className="primary" disabled={busy}>
                Lưu hồ sơ
              </button>
            )}
          </div>
        </form>
      </dialog>
    </>
  );
}
