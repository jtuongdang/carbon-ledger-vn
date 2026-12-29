import { useEffect, useRef, useState } from "react";
import { FilePenLine, X } from "lucide-react";
import { request } from "./api";
import { Preview, type InventoryPrint } from "./PrintPreview";
import { readMau06 } from "./mau06";
import "./forms.css";

const titles = {
  YEAR: "06 · Kiểm kê năm",
  PAIR: "06 · Kiểm kê hai năm",
  RESULT: "02 · Báo cáo giảm nhẹ (III)",
  PLAN: "02 · Kế hoạch giảm nhẹ (IV)",
};
type Code = keyof typeof titles;
type Job = { id: string; kind: string; revision: string; status: string };
type FormDataSet = {
  context: {
    year: number;
    total: string;
    prior?: { total: string };
    warnings: string[];
    supplement?: { revision: number; state: string; direct: string };
  };
  business: boolean;
  schema: { key: string; label: string; group: string; numeric: boolean }[];
  fields: Record<string, string>;
  revision: number;
  files: Job[];
  history: {
    action: string;
    time: string;
    reason: string;
    revision: number;
    file: string;
    date: string;
    place: string;
    signer: string;
    recipients: string;
  }[];
};
const actions: Record<string, string> = {
  FORM_SAVE: "Lưu dự thảo",
  FORM_ISSUE: "Ghi sổ phát hành",
  FORM_WITHDRAW: "Thu hồi",
};
const issues: Record<string, string> = {
  STALE_VERSION: "Hồ sơ đã thay đổi. Mở lại biểu mẫu để lấy bản mới nhất.",
  PRIOR_CHANGED: "Kỳ trước đã thay đổi. Cần lưu lại bản thuyết minh hai năm.",
  PRIOR_REQUIRED: "Thiếu kỳ liền trước đã khóa của cùng cơ sở.",
  TARGET_EXCEEDS_BASE: "Mục tiêu giảm vượt mức phát thải dự kiến.",
  INVALID_AMOUNT:
    "Nhập số không âm, tối đa 12 chữ số sau dấu phẩy, không tách hàng nghìn.",
  NUMBER_USED: "Số văn bản đã được sử dụng.",
  INVALID_REGISTER: "Kiểm tra các trường ghi sổ và ngày ký.",
  INVALID_PDF: "Chọn tệp PDF hợp lệ, tối đa 20 MB.",
  INCOMPLETE_FORM: "Cần điền đủ các mục trước khi ghi sổ.",
  INVALID_FIELD: "Kiểm tra nội dung và độ dài từng mục.",
};
const register = "Sổ phát hành";
export function FacilityForms({
  root,
  base,
  site,
}: {
  root: string;
  base: string;
  site: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, choose] = useState<Code>("YEAR");
  const [data, setData] = useState<FormDataSet>();
  const [fields, edit] = useState<Record<string, string>>({});
  const [section, show] = useState("");
  const [busy, wait] = useState(false);
  const [message, note] = useState("");
  const [preview, view] = useState<InventoryPrint>();
  const url = root + "/forms/" + code;
  const dirty =
    data && data.schema.some((f) => fields[f.key] !== data.fields[f.key]);
  const issued = data?.history[0]?.action === "FORM_ISSUE";
  const missing = data?.schema.filter((f) => !fields[f.key]?.trim()) ?? [];
  const groups = [...new Set(data?.schema.map((f) => f.group))];
  const unpaired = code === "PAIR" && !data?.context.prior;
  const files =
    data?.files.filter((f) => Number(f.revision) === data.revision) ?? [];
  const ready = files.length === 2 && files.every((f) => f.status === "DONE");
  const discard = () => !dirty || confirm("Bỏ các thay đổi chưa lưu?");
  function accept(value: FormDataSet) {
    setData(value);
    edit(value.fields);
  }
  async function run(work: () => Promise<void>) {
    wait(true);
    note("");
    try {
      await work();
    } catch (error) {
      const key = (error as Error).message;
      note(
        issues[key] ?? "Không xử lý được hồ sơ. Kiểm tra kết nối và thử lại.",
      );
    } finally {
      wait(false);
    }
  }
  async function open(next: Code) {
    if (!discard()) return;
    await run(async () => {
      const value: FormDataSet = await request(root + "/forms/" + next);
      choose(next);
      accept(value);
      show(value.schema[0].group);
    });
  }
  useEffect(() => {
    if (data && !preview && !dialog.current?.open) dialog.current?.showModal();
  }, [data, preview]);
  function close() {
    if (!busy && discard()) {
      dialog.current?.close();
      setData(undefined);
      note("");
    }
  }
  const link = (file: string) => "/api" + base + "/exports/" + file;
  async function output(job: Job) {
    const res = await fetch(link(job.id));
    if (!res.ok) throw Error("DOWNLOAD");
    return new Uint8Array(await res.arrayBuffer());
  }
  async function save(print: boolean) {
    if (!data) return;
    let current = data;
    if (
      dirty ||
      !data.revision ||
      data.history[0]?.action === "FORM_WITHDRAW"
    ) {
      const saved = await request(url, { revision: data.revision, fields });
      current = await request(url);
      if (current.revision !== saved.revision) throw Error("STALE_VERSION");
      accept(current);
    }
    const revision = current.revision;
    const pending = current.files.filter(
      (f) => Number(f.revision) === revision && f.status === "DEAD",
    );
    for (const job of pending)
      await request(base + "/jobs/" + job.id + "/retry", {});
    for (let i = 0; i < 65; i++) {
      current = await request(url);
      if (current.revision !== revision) throw Error("STALE_VERSION");
      const jobs = current.files.filter((f) => Number(f.revision) === revision);
      if (jobs.some((f) => f.status === "DEAD")) {
        accept(current);
        note("Đã lưu. Tạo tệp gặp lỗi, bấm Lưu để thử lại.");
        return;
      }
      if (jobs.length === 2 && jobs.every((f) => f.status === "DONE")) {
        accept(current);
        note("Đã lưu dự thảo v" + revision);
        if (print) {
          const document = await output(
            jobs.find((f) => f.kind === "FORM_DOCX")!,
          );
          const form = readMau06(document);
          dialog.current?.close();
          view({
            form,
            document,
            workbook: () => output(jobs.find((f) => f.kind === "FORM_XLSX")!),
          });
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 650));
    }
    note("Đang tạo tệp. Bấm Xem trước khi hoàn tất.");
  }
  if (preview) return <Preview data={preview} close={() => view(undefined)} />;
  return (
    <>
      <button disabled={busy} onClick={() => void open("YEAR")}>
        <FilePenLine size={16} />
        Lập Mẫu 06 và 02
      </button>
      {!data && message && <small role="alert">{message}</small>}
      {data && (
        <dialog
          ref={dialog}
          className="facility-forms"
          aria-label="Hồ sơ cấp cơ sở"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <div className="forms-title">
            <b>Hồ sơ cấp cơ sở · {site}</b>
            <button onClick={close} disabled={busy} aria-label="Đóng hồ sơ">
              <X size={17} />
            </button>
          </div>
          <div className="forms-types">
            {(Object.keys(titles) as Code[]).map((k) => (
              <button
                key={k}
                disabled={busy}
                aria-pressed={code === k}
                onClick={() => void open(k)}
              >
                {titles[k]}
              </button>
            ))}
          </div>
          <div className="forms-summary">
            {data.business ? "Hồ sơ nội bộ" : "Dữ liệu thử"} ·{" "}
            {data.context.year} · {data.context.total} tCO₂e
            {code === "PAIR" &&
              data.context.prior &&
              " · " +
                (data.context.year - 1) +
                " · " +
                data.context.prior.total +
                " tCO₂e"}
            {data.context.supplement &&
              " · Trực tiếp bổ sung " +
                data.context.supplement.direct +
                " tCO₂e · v" +
                data.context.supplement.revision +
                " chưa cộng vào sổ gốc"}
            {data.context.warnings.length > 0 &&
              " · " + data.context.warnings.length + " cảnh báo"}
          </div>
          <div className="forms-layout">
            <div className="forms-menu">
              {[...groups, register].map((name) => {
                const count = missing.filter((f) => f.group === name).length;
                return (
                  <button
                    key={name}
                    aria-pressed={section === name}
                    onClick={() => {
                      show(name);
                      note("");
                    }}
                  >
                    {name}
                    {count > 0 && <span>{count}</span>}
                  </button>
                );
              })}
            </div>
            <div key={section + code} className="forms-content">
              {unpaired ? (
                <p role="alert">
                  Cần khóa đủ năm {data.context.year - 1} và {data.context.year}{" "}
                  của cùng cơ sở. Có thể lập Mẫu 06 từng năm ở thẻ bên trái.
                </p>
              ) : section !== register ? (
                <div className="forms-fields">
                  {data.schema
                    .filter((f) => f.group === section)
                    .map((f) => (
                      <label key={f.key}>
                        {f.label}
                        {f.numeric ? (
                          <input
                            inputMode="decimal"
                            value={fields[f.key]}
                            disabled={busy || issued}
                            maxLength={28}
                            onChange={(e) =>
                              edit({ ...fields, [f.key]: e.target.value })
                            }
                          />
                        ) : (
                          <textarea
                            rows={3}
                            maxLength={1500}
                            disabled={busy || issued}
                            value={fields[f.key]}
                            onChange={(e) =>
                              edit({ ...fields, [f.key]: e.target.value })
                            }
                          />
                        )}
                      </label>
                    ))}
                </div>
              ) : (
                <>
                  {issued ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const reason = new FormData(e.currentTarget).get(
                          "reason",
                        );
                        if (confirm("Thu hồi văn bản đã ghi sổ?"))
                          void run(async () => {
                            await request(url + "/withdraw", {
                              revision: data.revision,
                              reason,
                            });
                            accept(await request(url));
                            note("Đã thu hồi. Lưu bản mới để cấp số khác.");
                          });
                      }}
                    >
                      <label>
                        Lý do thu hồi
                        <input name="reason" required maxLength={500} />
                      </label>
                      <button disabled={busy}>Thu hồi văn bản</button>
                    </form>
                  ) : dirty ||
                    !ready ||
                    missing.length ||
                    data.history[0]?.action !== "FORM_SAVE" ? (
                    <p>
                      Điền đủ các mục và lưu phiên bản trước khi ghi số văn bản
                      đã ký.
                    </p>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const body = new FormData(e.currentTarget);
                        body.set("revision", String(data.revision));
                        void run(async () => {
                          await request(url + "/issue", body);
                          accept(await request(url));
                          note("Đã ghi sổ bản ký ngoài.");
                        });
                      }}
                    >
                      <div className="forms-fields">
                        <label>
                          Số và ký hiệu
                          <input name="number" maxLength={80} required />
                        </label>
                        <label>
                          Địa danh
                          <input name="place" maxLength={120} required />
                        </label>
                        <label>
                          Ngày ký
                          <input name="date" type="date" required />
                        </label>
                        <label>
                          Chức vụ và họ tên người ký
                          <input name="signer" maxLength={180} required />
                        </label>
                        <label>
                          Nơi nhận
                          <input name="recipients" maxLength={500} required />
                        </label>
                        <label>
                          Bản đã ký ngoài ứng dụng · PDF
                          <input
                            type="file"
                            accept=".pdf"
                            name="file"
                            required
                          />
                        </label>
                      </div>
                      <label className="forms-check">
                        <input
                          type="checkbox"
                          required
                          name="confirmed"
                          value="yes"
                        />
                        Tôi đã kiểm tra nội dung, chữ ký và điều kiện phát hành
                        của bản PDF này.
                      </label>
                      <button disabled={busy}>
                        {data.business
                          ? "Ghi sổ phát hành"
                          : "Ghi sổ thử nghiệm"}
                      </button>
                    </form>
                  )}
                  <h4>Lịch sử phiên bản</h4>
                  {data.history.map((event) => (
                    <div
                      key={event.time + event.action}
                      className="forms-record"
                    >
                      <span>
                        {new Date(event.time).toLocaleDateString("vi-VN")} · v
                        {event.revision} · {actions[event.action]}
                        {event.action !== "FORM_SAVE" && " · " + event.reason}
                        {event.signer &&
                          " · " +
                            event.place +
                            " · " +
                            event.date +
                            " · " +
                            event.signer +
                            " · " +
                            event.recipients}
                      </span>
                      {event.action === "FORM_SAVE" &&
                        data.files
                          .filter(
                            (f) =>
                              Number(f.revision) === event.revision &&
                              f.status === "DONE",
                          )
                          .map((f) => (
                            <a key={f.id} download href={link(f.id)}>
                              {f.kind === "FORM_DOCX" ? "Word" : "Excel"}
                            </a>
                          ))}
                      {event.action === "FORM_ISSUE" && (
                        <a download href={link(event.file)}>
                          PDF lưu
                        </a>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
          <div className="forms-bottom">
            <span role="status">
              {busy
                ? "Đang xử lý…"
                : message ||
                  (issued
                    ? "Đã ghi sổ"
                    : (dirty ? "Chưa lưu" : "Dự thảo v" + data.revision) +
                      " · Còn thiếu " +
                      missing.length +
                      " mục")}
            </span>
            <button
              disabled={busy || unpaired || issued}
              onClick={() => void run(() => save(false))}
            >
              Lưu dự thảo
            </button>
            <button
              className="primary"
              disabled={busy || unpaired || issued}
              onClick={() => void run(() => save(true))}
            >
              Lưu và xem trước
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
