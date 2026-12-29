import { Activity, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers3,
  LogOut,
  Files,
  Table2,
  FileCheck2,
  Plus,
  House,
  CircleHelp,
  ChevronRight,
  UserRound,
  KeyRound,
  Eye,
  EyeOff,
  Clock3,
  LockKeyhole,
  X,
  Building2,
  Wifi,
  WifiOff,
  RefreshCw,
  Leaf,
} from "lucide-react";
import { request, type Client, type Facility } from "./api";
import { OrgSwitcher } from "./OrgSwitcher";
import { Queue } from "./Queue";
import { Ledger } from "./Ledger";
import { Reports, AuditView } from "./Reports";
import { Security, References, Company } from "./Business";
import "@fontsource-variable/inter";
import "./style.css";
import "./desktop.css";
import { Supplement } from "./Supplement";

type User = { strong: boolean; name: string; user: string; clients: Client[] };
const modules = [
  { title: "Trang chủ", tab: "Tổng quan", icon: House, color: "#bc7108" },
  {
    title: "Xác minh chứng từ",
    tab: "Chứng từ",
    icon: Files,
    color: "#2175c2",
  },
  {
    title: "Sổ phát thải",
    tab: "Sổ phát thải",
    icon: Table2,
    color: "#07856a",
  },
  {
    title: "Khóa kỳ & xuất báo cáo",
    tab: "Báo cáo",
    icon: FileCheck2,
    color: "#6655a9",
  },
  { title: "Kiểm kê mở rộng", tab: "Mở rộng", icon: Layers3, color: "#12716b" },
];
function Brand() {
  return (
    <div className="brand">
      <span>
        <Layers3 size={31} />
      </span>
      CarbonLedger <b>VN</b>
    </div>
  );
}
function FirstUse() {
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  return (
    <div className="login scenery">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const password = String(form.get("password")),
            auditorPassword = String(form.get("auditorPassword"));
          if (password !== form.get("confirm"))
            return fail("Mật khẩu quản lý chưa khớp.");
          if (password === auditorPassword)
            return fail("Hai tài khoản cần mật khẩu khác nhau.");
          wait(true);
          try {
            await request("/setup", { password, auditorPassword });
            await request("/login", { name: "hse", password });
            location.reload();
          } catch {
            fail("Không thể khởi tạo. Kiểm tra mật khẩu và mở lại ứng dụng.");
            wait(false);
          }
        }}
      >
        <Brand />
        <h2>Thiết lập lần đầu</h2>
        <p style={{ color: "#38536a" }}>
          Đặt mật khẩu riêng cho từng tài khoản, từ 15 đến 128 ký tự. Lưu mật
          khẩu ở nơi an toàn.
        </p>
        {Object.entries({
          password: "Quản lý doanh nghiệp · hse",
          confirm: "Xác nhận mật khẩu quản lý",
          auditorPassword: "Thẩm định viên · auditor",
        }).map(([key, label]) => (
          <div key={key}>
            <label htmlFor={key}>{label}</label>
            <div className="credential">
              <LockKeyhole size={16} />
              <input
                id={key}
                type="password"
                name={key}
                required
                minLength={15}
                maxLength={128}
                autoComplete="new-password"
              />
            </div>
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          Khởi tạo sổ kiểm kê
        </button>
      </form>
    </div>
  );
}
function Login() {
  const [shown, show] = useState(false),
    [busy, wait] = useState(false),
    [error, setError] = useState("");
  const [challenge, otp] = useState(false);
  const [mode, setMode] = useState<"login" | "device" | "password">("login");
  const [pair, setPair] = useState<{ ticket: string; secret: string } | null>(
    null,
  );
  const recovery = mode !== "login";
  const remembered = localStorage.getItem("carbon.account") || "";
  return (
    <div className="login scenery">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          wait(true);
          try {
            const name = String(form.get("name")).trim();
            if (
              mode === "password" &&
              form.get("password") !== form.get("repeat")
            ) {
              setError("Mật khẩu nhập lại chưa khớp.");
              wait(false);
              return;
            }
            const result = await request("/login", {
              name,
              password: form.get("password"),
              code: form.get("code"),
              recovery: recovery
                ? String(form.get("recovery")).trim().toUpperCase()
                : null,
              ticket: pair?.ticket,
              resetPassword: mode === "password",
            });
            if (result?.ticket) {
              setPair(result);
              wait(false);
              setError("");
              return;
            }
            if (form.has("remember"))
              localStorage.setItem("carbon.account", name);
            else localStorage.removeItem("carbon.account");
            location.reload();
          } catch (e) {
            wait(false);
            if (
              e instanceof Error &&
              ["MFA_REQUIRED", "INVALID_OTP"].includes(e.message)
            ) {
              otp(true);
              setError(
                e.message === "INVALID_OTP"
                  ? "Mã đã dùng hoặc không đúng. Hãy đợi mã mới."
                  : "Nhập mã từ ứng dụng xác thực.",
              );
              return;
            }
            if (e instanceof Error && e.message === "SETUP_EXPIRED") {
              setPair(null);
              setError("Mã ghép đã hết hạn. Hãy bắt đầu lại.");
              return;
            }
            if (e instanceof Error && e.message === "TOO_MANY_ATTEMPTS") {
              setError("Đã vượt giới hạn. Thử lại sau 2 phút.");
              return;
            }
            setError(
              e instanceof Error && e.message === "INVALID_LOGIN"
                ? recovery
                  ? "Kiểm tra tài khoản HSE, mã khôi phục và thông tin đã nhập."
                  : "Kiểm tra tài khoản và mật khẩu."
                : "Không kết nối được dịch vụ đăng nhập.",
            );
          }
        }}
      >
        <Brand />
        <h1>{recovery ? "Khôi phục tài khoản HSE" : "Đăng nhập hệ thống"}</h1>
        <label htmlFor="name">Tài khoản</label>
        <div className="credential">
          <UserRound size={17} />
          <input
            autoFocus={!remembered}
            key={mode}
            defaultValue={recovery ? "hse" : remembered}
            readOnly={recovery}
            id="name"
            name="name"
            required
            autoComplete="username"
            placeholder="Nhập tên tài khoản"
          />
        </div>
        <label htmlFor="password">
          {mode === "password" ? "Mật khẩu mới (15–128 ký tự)" : "Mật khẩu"}
        </label>
        <div className="credential">
          <KeyRound size={17} />
          <input
            key={mode}
            id="password"
            minLength={mode === "password" ? 15 : undefined}
            maxLength={128}
            autoFocus={!!remembered}
            type={shown ? "text" : "password"}
            name="password"
            required
            autoComplete={
              mode === "password" ? "new-password" : "current-password"
            }
            placeholder="Nhập mật khẩu"
          />
          <button
            type="button"
            aria-label={shown ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            onClick={() => show(!shown)}
          >
            {shown ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {mode === "password" && (
          <>
            <label htmlFor="repeat">Nhập lại mật khẩu mới</label>
            <div className="credential">
              <input
                type="password"
                name="repeat"
                id="repeat"
                required
                autoComplete="new-password"
              />
            </div>
          </>
        )}
        {recovery && (
          <>
            <label htmlFor="recovery">Mã khôi phục dùng một lần</label>
            <div className="credential">
              <input
                id="recovery"
                type="password"
                name="recovery"
                pattern="[0-9a-fA-F]{24}"
                required
                readOnly={!!pair}
                autoComplete="off"
              />
            </div>
            {pair && (
              <p>
                Thêm khóa này vào ứng dụng xác thực mới trong 5 phút.
                <code className="secret">{pair.secret}</code>
              </p>
            )}
          </>
        )}
        {((challenge && !recovery) || mode === "password" || pair) && (
          <>
            <label htmlFor="otp">Mã xác thực</label>
            <div className="credential">
              <LockKeyhole size={16} />
              <input
                required
                pattern="[0-9]{6}"
                name="code"
                id="otp"
                autoFocus
                autoComplete="one-time-code"
              />
            </div>
          </>
        )}
        <label className="remember">
          <input
            type="checkbox"
            name="remember"
            defaultChecked={!!remembered}
          />{" "}
          Ghi nhớ tài khoản
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>
          {busy
            ? "Đang kết nối…"
            : mode === "password"
              ? "Đặt lại mật khẩu"
              : mode === "device"
                ? pair
                  ? "Xác nhận thiết bị mới"
                  : "Ghép thiết bị mới"
                : "Đăng nhập"}{" "}
          <ChevronRight size={17} />
        </button>
        <div className="login-recovery">
          {(["device", "password", "login"] as const)
            .filter((v) => (recovery ? v === "login" : v !== "login"))
            .map((v) => (
              <button
                type="button"
                key={v}
                disabled={busy}
                onClick={() => {
                  setMode(v);
                  setPair(null);
                  otp(false);
                  setError("");
                  show(false);
                }}
              >
                {v === "device"
                  ? "Mất thiết bị OTP"
                  : v === "password"
                    ? "Quên mật khẩu HSE"
                    : "Quay lại đăng nhập"}
              </button>
            ))}
        </div>
      </form>
    </div>
  );
}
function Clock() {
  const [now, set] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => set(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="clock">
      <Clock3 size={13} />
      {now.toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })}{" "}
      · {now.toLocaleTimeString("vi-VN")}
    </span>
  );
}
function Connection() {
  const [connected, set] = useState<boolean>();
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const result = await fetch("/api/health", {
          signal: AbortSignal.timeout(4000),
        });
        if (active) set(result.ok);
      } catch {
        if (active) set(false);
      }
    }
    check();
    const timer = setInterval(check, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  return (
    <span className={connected ? "ok" : ""}>
      {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
      {connected == null
        ? "Đang kiểm tra"
        : connected
          ? "Đã kết nối"
          : "Mất kết nối"}
    </span>
  );
}
import { Manage } from "./Manage";
import { Overview } from "./Overview";
function App() {
  const [setup, setSetup] = useState(false);
  const [me, setMe] = useState<User | null>(),
    [message, notify] = useState("");
  const [trace, showLine] = useState<{ line: string; period: string }>();
  const [review, inspect] = useState(
    new URLSearchParams(location.search).get("review") || "",
  );
  const [page, go] = useState(0),
    [tabs, changeTabs] = useState([0]);
  const [org, choose] = useState(""),
    [sites, setSites] = useState<Facility[]>([]),
    [period, select] = useState("");
  const [tick, update] = useState(0),
    [revisions, bump] = useState(modules.map(() => 0));
  const help = useRef<HTMLDialogElement>(null),
    year = useRef<HTMLDialogElement>(null);
  const refresh = () => update((x) => x + 1);
  function discardSupplement() {
    return (
      !document.querySelector('.supplement[data-pending="yes"]') ||
      window.confirm("Kiểm kê mở rộng có dữ liệu chưa lưu. Bỏ thay đổi?")
    );
  }
  function reloadPage() {
    if (page === 4 && !discardSupplement()) return;
    refresh();
    bump((values) => values.map((n, i) => (i === page ? n + 1 : n)));
  }
  function open(index: number) {
    changeTabs((current) =>
      current.includes(index) ? current : [...current, index],
    );
    go(index);
  }
  function close(index: number) {
    if (!index || (index === 4 && !discardSupplement())) return;
    const next = tabs.filter((t) => t !== index);
    changeTabs(next);
    if (index === page) go(next[Math.max(0, tabs.indexOf(index) - 1)]);
  }
  useEffect(() => {
    request("/me")
      .then((u) => {
        setMe(u);
        const last = localStorage.getItem("carbon.org." + u.user);
        choose(
          u.clients.find((c: Client) => c.id === last)?.id ||
            u.clients[0]?.id ||
            "",
        );
      })
      .catch(async () => {
        const status = await request("/setup").catch(() => null);
        setSetup(!!status?.required);
        setMe(null);
      });
  }, []);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => notify(""), 5000);
    return () => clearTimeout(t);
  }, [message]);
  const base = "/v1/orgs/" + org;
  const preference = "carbon.period." + me?.user + "." + org;
  const [unavailable, failed] = useState(false);
  useEffect(() => {
    if (me && org && sites.some((s) => s.period === period)) {
      localStorage.setItem("carbon.org." + me.user, org);
      localStorage.setItem(preference, period);
    }
  }, [period, sites, preference]);
  useEffect(() => {
    if (!org) return;
    if (!me?.strong && me?.clients.some((c) => c.id === org && c.business))
      return;
    let active = true;
    failed(false);
    request(base + "/facilities")
      .then((s: Facility[]) => {
        if (!active) return;
        setSites(s);
        select(
          (prev) =>
            s.find((f) => f.period === prev)?.period ||
            s.find((f) => f.period === localStorage.getItem(preference))
              ?.period ||
            s[0]?.period ||
            "",
        );
      })
      .catch((e) => {
        if (active) {
          failed(true);
          notify(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, [org, tick]);
  useEffect(() => {
    if (!me) return;
    function key(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (e.altKey && /^Digit[1-5]$/.test(e.code))
        open(Number(e.code.slice(-1)) - 1);
      else if (e.ctrlKey && e.key === "F4") close(page);
      else if (e.key === "F1") help.current?.showModal();
      else if (e.key === "F5") {
        reloadPage();
      } else return;
      e.preventDefault();
    }
    function nativeCommand(event: Event) {
      if (document.querySelector("dialog[open]")) return;
      const action = (event as CustomEvent).detail;
      if (typeof action === "number" && modules[action]) open(action);
      else if (action === "close") close(page);
      else if (action === "refresh") reloadPage();
      else if (action === "help") help.current?.showModal();
      else if (["security", "company", "references"].includes(action)) {
        const target = document.getElementById(action);
        if (target) target.click();
        else notify("Chức năng dành cho quản lý HSE.");
      }
    }
    window.addEventListener("carbon-workspace", nativeCommand);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("carbon-workspace", nativeCommand);
    };
  }, [page, tabs, org, me]);
  if (me === undefined) return <main>Đang kết nối…</main>;
  if (!me) return setup ? <FirstUse /> : <Login />;
  const client = me.clients.find((c) => c.id === org),
    site = sites.find((s) => s.period === period);
  const context =
    site && client
      ? { base, site, client, refresh, notify, user: me.user }
      : null;
  const logout = async () => {
    if (!discardSupplement()) return;
    await request("/logout", {});
    location.reload();
  };
  if (me.name === "auditor") {
    const token = review;
    return (
      <main className="review">
        <form
          className="tools"
          onSubmit={(e) => {
            e.preventDefault();
            const s = String(new FormData(e.currentTarget).get("link")).trim();
            let id = s;
            try {
              id = new URL(s).searchParams.get("review") || "";
            } catch {}
            inspect(id);
          }}
        >
          <strong>CarbonLedger VN · Thẩm định</strong>
          <input
            name="link"
            required
            placeholder="Dán liên kết thẩm định"
            aria-label="Liên kết thẩm định"
            style={{ flex: 1 }}
          />
          <button className="primary">Mở hồ sơ</button>
          <Security name={me.name} strong={me.strong} />
          <button type="button" onClick={logout}>
            Đăng xuất
          </button>
        </form>
        {/^[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(token) ? (
          <AuditView key={token} token={token} />
        ) : (
          <div className="empty">
            {token
              ? "Liên kết không hợp lệ."
              : "Dán liên kết do quản lý cấp để xem hồ sơ."}
          </div>
        )}
      </main>
    );
  }
  return (
    <div className="app">
      <nav className="ribbon" aria-label="Phân hệ">
        <span className="mini-brand">
          <Leaf size={17} />
          CarbonLedger VN
        </span>
        {modules.map(({ title, icon: Icon, color }, i) => (
          <button
            key={i}
            aria-pressed={page === i}
            onClick={() => open(i)}
            title={title + " (Alt+" + (i + 1) + ")"}
          >
            <Icon size={16} color={color} />
            {title}
          </button>
        ))}
        <button
          onClick={() => {
            reloadPage();
          }}
          title="Tải lại phân hệ (F5)"
        >
          <RefreshCw size={15} color="#2578ac" />
          Làm mới
        </button>
        <button onClick={() => help.current?.showModal()}>
          <CircleHelp size={16} color="#3263ab" />
          Trợ giúp
        </button>
        <button className="exit" onClick={logout}>
          <LogOut size={16} color="#c0362c" />
          Đăng xuất
        </button>
      </nav>
      <header>
        <Building2 size={15} />
        {org && (
          <>
            <span className="switch-label">Khách hàng</span>
            <OrgSwitcher
              clients={me.clients}
              sites={sites}
              org={org}
              period={period}
              choose={(id) => {
                if (!discardSupplement()) return;
                setSites([]);
                select("");
                choose(id);
              }}
              select={(next) => {
                if (next === period || discardSupplement()) select(next);
              }}
            />
          </>
        )}
        {client?.role === "HSE_MANAGER" && site && !client.business && (
          <button onClick={() => year.current?.showModal()}>
            <Plus size={14} />
            Tạo kỳ
          </button>
        )}
        {me.name === "hse" && client?.business && site && (
          <Company
            key={period}
            site={site}
            base={base}
            user={me.user}
            strong={me.strong}
          />
        )}
        {me.name === "hse" && (
          <Company base={base} user={me.user} strong={me.strong} />
        )}
        {context && me.name === "hse" && client?.business && me.strong && (
          <Manage {...context} />
        )}
        <References />
        <Security strong={me.strong} name={me.name} />
        <span className={client?.business ? "tag" : "tag warn"}>
          {!org ? "Cục bộ" : client?.business ? "Doanh nghiệp" : "Dữ liệu thử"}
        </span>
      </header>
      <main key={org + period}>
        {!context &&
          (!org ? (
            <div className="empty panel">
              <Building2 size={36} />
              <h2>
                {me.name === "hse"
                  ? "Thiết lập doanh nghiệp đầu tiên"
                  : "Chưa được cấp quyền truy cập"}
              </h2>
              {me.name === "hse" && (
                <>
                  <p>
                    {me.strong
                      ? "Nhập thông tin doanh nghiệp, cơ sở và kỳ kiểm kê."
                      : "Bật xác thực hai bước trước khi tạo hồ sơ doanh nghiệp."}
                  </p>
                  <button
                    className="primary"
                    onClick={() =>
                      document
                        .getElementById(me.strong ? "company" : "security")
                        ?.click()
                    }
                  >
                    {me.strong ? "Tạo doanh nghiệp" : "Thiết lập bảo mật"}
                  </button>
                </>
              )}
            </div>
          ) : client?.business && !me.strong ? (
            <div className="empty panel">
              <LockKeyhole size={32} />
              <h3>Hồ sơ doanh nghiệp yêu cầu xác thực hai bước</h3>Chọn Bảo mật
              để ghép mã và thay mật khẩu tạm.
            </div>
          ) : unavailable ? (
            <div className="empty">
              Không tải được danh sách cơ sở.
              <button onClick={refresh}>Thử lại</button>
            </div>
          ) : (
            <p>Đang tải cơ sở…</p>
          ))}
        {context &&
          tabs.map((i) => (
            <Activity
              key={i + ":" + revisions[i]}
              mode={page === i ? "visible" : "hidden"}
            >
              <div
                className="workspace"
                role="tabpanel"
                id={"view-" + i}
                aria-label={modules[i].title}
              >
                {i === 0 && <Overview {...context} open={open} />}
                {i === 1 && <Queue {...context} />}
                {i === 2 && <Ledger {...context} trace={trace} />}
                {i === 4 && (
                  <Supplement
                    key={context.base + context.site.period}
                    {...context}
                  />
                )}
                {i === 3 && (
                  <Reports
                    {...context}
                    trace={(line) => {
                      showLine({ line, period });
                      open(2);
                    }}
                    queue={() => open(1)}
                  />
                )}
              </div>
            </Activity>
          ))}
      </main>
      <div className="tab-strip">
        <div className="tabs" role="tablist" aria-label="Cửa sổ đang mở">
          {tabs.map((i) => (
            <div key={i} className={i === page ? "current" : ""}>
              <button
                role="tab"
                aria-controls={"view-" + i}
                aria-selected={i === page}
                onClick={() => open(i)}
              >
                {modules[i].tab}
              </button>
              {i !== 0 && (
                <button
                  title="Đóng thẻ"
                  aria-label={"Đóng " + modules[i].tab}
                  onClick={() => close(i)}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
        {message && (
          <button
            className="toast"
            aria-live="polite"
            title="Đóng thông báo"
            onClick={() => notify("")}
          >
            {message}
          </button>
        )}
      </div>
      <footer>
        <Connection />
        <span>
          <UserRound size={14} />
          {me.name} · {client?.workspace} ·{" "}
          {client?.role === "HSE_MANAGER" ? "Quản lý HSE" : "Nhập liệu"}
        </span>
        <strong>{site?.name}</strong>
        <span>
          {site?.run && <LockKeyhole size={13} />} {site?.start.slice(0, 4)} ·{" "}
          {site?.run ? "Đã khóa" : "Đang mở"}
        </span>
        <Clock />
        <button onClick={() => help.current?.showModal()}>
          <CircleHelp size={13} />
          F1
        </button>
      </footer>
      <dialog ref={help}>
        <form method="dialog">
          <h3>Phím tắt</h3>
          {modules.map((m, i) => (
            <p key={i}>
              <kbd>Alt + {i + 1}</kbd>
              {m.title}
            </p>
          ))}
          <p>
            <kbd>Ctrl + F4</kbd>Đóng thẻ hiện tại (⌘W)
          </p>
          <p>
            <kbd>F5</kbd>Tải lại dữ liệu
          </p>
          <p>
            <kbd>J / K</kbd>Chứng từ kế tiếp / trước
          </p>
          <p>
            <kbd>F</kbd>Phóng đến vùng số lượng
          </p>
          <p>
            <kbd>⌘ / Ctrl + Enter</kbd>Xác nhận chứng từ hoặc kiểm tra báo cáo
          </p>
          <p>
            <kbd>/</kbd>Tìm trong sổ phát thải
          </p>
          <button className="primary">Đóng</button>
        </form>
      </dialog>
      <dialog ref={year}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!site) return;
            try {
              const value = Number(new FormData(e.currentTarget).get("year"));
              const p = await request(
                base + "/facilities/" + site.id + "/periods",
                { year: value },
              );
              year.current?.close();
              select(p.period);
              refresh();
              notify("Đã tạo kỳ " + value);
            } catch (e) {
              notify(String(e));
              year.current?.close();
            }
          }}
        >
          <h3>Tạo kỳ kiểm kê · {site?.name}</h3>
          <label>
            Năm kiểm kê{" "}
            <input
              name="year"
              type="number"
              min="1991"
              max="2099"
              required
              defaultValue={new Date().getFullYear() + 1}
            />
          </label>
          <div className="actions">
            <button type="button" onClick={() => year.current?.close()}>
              Hủy
            </button>
            <button className="primary">Tạo kỳ</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
