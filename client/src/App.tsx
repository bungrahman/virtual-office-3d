import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Anchor,
ArrowDown,
ArrowLeft,
ArrowRight,
ArrowUp,
BedDouble,
Bike,
Brain,
Building2,
Car,
Check,
ChevronDown,
ClipboardList,
Clock3,
Copy,
Download,
FileText,
Footprints,
Image as ImageIcon,
Landmark,
LayoutTemplate,
Loader2,
MessageCircle,
Move,
Paperclip,
Pause,
Pencil,
Play,
Plus,
RefreshCw,
RotateCcw,
RotateCw,
Send,
Settings as SettingsIcon,
Shield,
Sparkles,
Trash2,
Type,
Upload,
Users,
Video,
Waves,
X,
} from "lucide-react";
import { fileToBase64, setFailureNoticeText } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { api, type ApiResponse } from "./api";
import type { Actions } from "../../server/src/actions";
import {
IslandScene,
activityFor,
type CameraMode,
type FocusZone,
type VehicleKind,
} from "./IslandScene";

const FIELDS = actionFields<typeof Actions>();

setFailureNoticeText((_error, message) =>
  /^(Expected|Invalid|String must|Number must|Array must)/.test(message)
    ? "Ada isian yang belum pas. Periksa lagi formulirnya ya."
    : message,
);

type State = ApiResponse<typeof api, "getState">;
type Employee = State["employees"][number];
type Task = State["tasks"][number];

const ZONE_LABELS: Record<string, string> = {
  kantor: "Area Kerja",
  meeting: "Ruang Meeting",
  pantry: "Pantry",
  mess: "Mess",
  parkir: "Parkir & Pos",
  lapangan: "Lapangan",
};

const STATUS_LABELS: Record<string, string> = {
  idle: "Siaga",
  working: "Bekerja",
  break: "Istirahat",
  resting: "Tidur",
};

const TASK_STATUS: Record<string, { label: string; cls: string }> = {
  rencana: { label: "RENCANA — menunggu Gas Kerjakan", cls: "bg-amber-100 text-amber-900" },
  berjalan: { label: "Sedang berjalan", cls: "bg-emerald-100 text-emerald-900" },
  ditahan: { label: "Ditahan dulu", cls: "bg-slate-200 text-slate-800" },
  selesai: { label: "Selesai — produk jadi siap", cls: "bg-teal-100 text-teal-900" },
  dibatalkan: { label: "Dibatalkan", cls: "bg-rose-100 text-rose-900" },
};

const MEMORY_CATEGORY_LABELS: Record<string, string> = {
  pelajaran: "Pelajaran",
  preferensi_owner: "Preferensi pemilik",
  kesalahan_dihindari: "Kesalahan dihindari",
  pola_disetujui: "Pola disetujui",
  log_kerja: "Log kerja",
  catatan_owner: "Catatan pemilik",
};

const MEMORY_SOURCE_LABELS: Record<string, string> = {
  seed: "seed jobdesc/riwayat",
  owner: "dari pemilik",
  approved: "dari persetujuan",
  revision: "dari revisi",
  redo: "dari ulangi",
  worklog: "log kerja",
};

const STEP_STATUS: Record<string, string> = {
  menunggu: "Menunggu giliran",
  proses: "Sedang dikerjakan",
  menunggu_review: "Menunggu review finalmu",
  selesai: "Selesai",
};

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------------------------------------------------------------------------
// Client reference documents (compro PDF / product images) uploaded per
// task. Employees read the extracted PDF text + image working copies as
// the source of truth for business data and product visuals.
// ---------------------------------------------------------------------------

const ATTACHMENT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";
const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const ATTACHMENT_MAX_FILES = 12;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function validateAttachmentFiles(
  files: File[],
  existingCount: number,
): { accepted: File[]; error: string } {
  const accepted: File[] = [];
  const problems: string[] = [];
  for (const file of files) {
    if (!ATTACHMENT_ACCEPT.split(",").includes(file.type)) {
      problems.push(
        `"${file.name}" tipe ${file.type || "tidak dikenal"} tidak didukung (hanya JPG/PNG/WebP/PDF)`,
      );
    } else if (file.size > ATTACHMENT_MAX_BYTES) {
      problems.push(
        `"${file.name}" ${formatBytes(file.size)} melebihi batas 10 MB per file`,
      );
    } else if (file.size === 0) {
      problems.push(`"${file.name}" kosong`);
    } else if (existingCount + accepted.length >= ATTACHMENT_MAX_FILES) {
      problems.push(
        `maksimal ${ATTACHMENT_MAX_FILES} dokumen per tugas, "${file.name}" tidak ikut terunggah`,
      );
    } else {
      accepted.push(file);
    }
  }
  return { accepted, error: problems.join("; ") };
}

/**
 * Downscaled JPEG/PNG working copy of an uploaded image (max 1400px,
 * base64 capped) that employees/production read; the original file is
 * stored untouched for preview/download.
 */
async function imageWorkingCopy(
  file: File,
): Promise<{ dataBase64: string; contentType: "image/jpeg" | "image/png" } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    if (file.type !== "image/png") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const toBase64 = async (
      type: "image/jpeg" | "image/png",
      quality?: number,
    ): Promise<string | null> => {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, type, quality),
      );
      if (!blob) return null;
      const { dataBase64 } = await fileToBase64(
        new File([blob], "working", { type }),
      );
      return dataBase64;
    };
    if (file.type === "image/png") {
      const png = await toBase64("image/png");
      if (png && png.length <= 1_000_000) {
        return { dataBase64: png, contentType: "image/png" };
      }
    }
    for (const quality of [0.85, 0.7, 0.55]) {
      const jpeg = await toBase64("image/jpeg", quality);
      if (jpeg && jpeg.length <= 1_000_000) {
        return { dataBase64: jpeg, contentType: "image/jpeg" };
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function uploadAttachmentFile(taskId: number, file: File) {
  const { dataBase64 } = await fileToBase64(file);
  const working =
    file.type === "application/pdf" ? null : await imageWorkingCopy(file);
  return api.addTaskAttachment({
    taskId,
    fileName: file.name,
    contentType: file.type as
      | "image/jpeg"
      | "image/png"
      | "image/webp"
      | "application/pdf",
    dataBase64,
    workingDataBase64: working?.dataBase64,
    workingContentType: working?.contentType,
  });
}

function AttachmentPicker({
  files,
  onChange,
  existingCount,
  disabled,
  inputId,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  existingCount: number;
  disabled?: boolean;
  inputId: string;
}) {
  const [error, setError] = useState("");
  return (
    <div>
      <label
        htmlFor={inputId}
        className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-teal-400 bg-teal-50 px-3 text-sm font-bold text-teal-900"
      >
        <Upload size={16} /> Upload dokumen client (gambar / PDF compro)
      </label>
      <input
        id={inputId}
        type="file"
        accept={ATTACHMENT_ACCEPT}
        multiple
        disabled={disabled}
        aria-label="Pilih dokumen client gambar JPG PNG WebP atau PDF company profile"
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (picked.length === 0) return;
          const { accepted, error: problem } = validateAttachmentFiles(
            picked,
            existingCount + files.length,
          );
          setError(problem);
          if (accepted.length > 0) onChange([...files, ...accepted]);
        }}
      />
      <p className="mt-1 text-xs text-[var(--dim)]">
        JPG/PNG/WebP atau PDF, maks 10 MB per file, maks {ATTACHMENT_MAX_FILES}{" "}
        dokumen per tugas. Teks PDF + gambar produk/layanan di dalamnya
        diekstrak otomatis (maks 8 gambar dari 15 halaman pertama) dan
        dipakai karyawan sebagai sumber data bisnis &amp; aset visual —
        PDF hasil scan tanpa lapisan teks tidak terbaca, unggah gambarnya
        terpisah bila perlu.
      </p>
      {files.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1.5">
          {files.map((file, i) => (
            <li
              key={`${file.name}-${i}`}
              className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-sm"
            >
              {file.type === "application/pdf" ? (
                <FileText size={15} className="shrink-0 text-rose-600" />
              ) : (
                <ImageIcon size={15} className="shrink-0 text-teal-700" />
              )}
              <span className="min-w-0 flex-1 truncate font-medium text-[var(--text)]">
                {file.name}
              </span>
              <span className="shrink-0 text-xs text-[var(--dim)]">
                {formatBytes(file.size)}
              </span>
              <button
                type="button"
                aria-label={`Hapus ${file.name} dari daftar upload`}
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="mt-1.5 text-sm font-medium text-rose-700">{error}</p>
      ) : null}
    </div>
  );
}

function packageToText(task: Task): string {
  if (!task.packageJson) return "";
  try {
    const pkg = JSON.parse(task.packageJson) as {
      judul: string;
      brief: string;
      format: string;
      modelVideo: string;
      tujuan: string;
      cta: string;
      bagian: { langkah: string; hasil: string }[];
      qc: string[];
    };
    const lines = [
      `PAKET KONTEN — ${pkg.judul}`,
      `Format: ${pkg.format}${pkg.modelVideo ? ` (${pkg.modelVideo})` : ""} • Tujuan: ${pkg.tujuan} • CTA: ${pkg.cta || "-"}`,
      `Brief: ${pkg.brief}`,
      "",
    ];
    if (task.productTitle || task.productDescription) {
      lines.push(
        "===== PRODUK JADI =====",
        `Judul: ${task.productTitle ?? "-"}`,
        `Keyword: ${task.productKeywords ?? "-"}`,
        "Deskripsi/Caption:",
        task.productDescription ?? "-",
        task.productKind === "teks"
          ? "File produk: teks siap posting di atas."
          : task.productKind === "landing"
            ? "File produk: landing page satu file HTML mandiri terlampir di kartu tugas Virtual Office (unduh terpisah dari file .txt ini; judul di atas adalah title tag, deskripsi di atas adalah meta description)."
            : `File produk: ${task.productKind ?? "media"} final terlampir di kartu tugas Virtual Office (unduh terpisah dari file .txt ini).`,
        "",
      );
    }
    for (const b of pkg.bagian) {
      lines.push(`===== ${b.langkah.toUpperCase()} =====`, b.hasil, "");
    }
    lines.push("===== QC (WAJIB /HIDUP) =====", ...pkg.qc.map((q) => `- ${q}`));
    return lines.join("\n");
  } catch {
    return task.packageJson;
  }
}

function periodLabel(clockText: string): string {
  const hh = Number(clockText.slice(0, 2));
  if (Number.isNaN(hh)) return "";
  if (hh >= 5 && hh < 11) return "Pagi";
  if (hh >= 11 && hh < 15) return "Siang";
  if (hh >= 15 && hh < 18) return "Sore";
  if (hh >= 18 && hh < 22) return "Malam";
  return "Tengah malam";
}

/** Live activity label for the Tim panel — same clock-driven schedule the
 * 3D scene runs (mirrors activityFor in IslandScene). */
function liveActivity(emp: Employee, clockText: string): string {
  const hh = Number(clockText.slice(0, 2));
  const mm = Number(clockText.slice(3, 5));
  if (Number.isNaN(hh) || Number.isNaN(mm)) return STATUS_LABELS[emp.status] ?? emp.status;
  const act = activityFor(emp, hh * 60 + mm);
  // Prayer, meals, and sleep outrank even an approved task step — the
  // scene pauses the desk work for those too, so the label stays truthful.
  if (act.key === "sholat" || act.key === "makan" || act.key === "tidur") return act.label;
  if (emp.status === "working") return "Bekerja (tugas)";
  return act.label;
}

// ---------------------------------------------------------------------------
// Sheet (popup panel over the 3D scene)
// ---------------------------------------------------------------------------

function Sheet({
  title,
  icon,
  onClose,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="absolute inset-0 z-30 flex items-end justify-center sm:items-stretch sm:justify-end">
      <button
        type="button"
        aria-label="Tutup panel"
        className="absolute inset-0 bg-[#082730]/50"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-label={title}
        className="nice-scroll relative max-h-[88dvh] w-full overflow-y-auto rounded-t-3xl bg-[var(--surface)] shadow-2xl sm:h-full sm:max-h-none sm:w-[440px] sm:rounded-none"
      >
        <div className="p-4 pb-12 sm:p-5 sm:pb-12">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="font-display flex items-center gap-2 text-lg font-extrabold text-[var(--text)]">
              <span className="text-[var(--accent)]">{icon}</span>
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={`Tutup panel ${title}`}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/5 text-[var(--text)]"
            >
              <X size={18} />
            </button>
          </div>
          {children}
        </div>
        <div className="pb-safe" />
      </section>
    </div>
  );
}

function Chip({
  label,
  onRemove,
}: {
  label: string;
  onRemove?: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#17252b] py-1 pr-2 pl-3 text-xs font-semibold text-white">
      {label}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Batalkan pilihan ${label}`}
          className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20"
        >
          <X size={12} />
        </button>
      ) : null}
    </span>
  );
}

function SegButton({
  active,
  onClick,
  children,
  label,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold transition ${
        active
          ? "bg-[var(--accent)] text-white shadow"
          : "bg-black/5 text-[var(--text)]"
      }`}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Chat panel
// ---------------------------------------------------------------------------

function ChatPanel({
  data,
  employeeId,
  setEmployeeId,
  onBuatRencana,
}: {
  data: State;
  employeeId: number | null;
  setEmployeeId: (id: number) => void;
  onBuatRencana: () => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const emp =
    data.employees.find((e) => e.id === employeeId) ?? data.employees[0];
  const thread = data.messages.filter(
    (m) =>
      (emp && m.employeeId === emp.id) ||
      (emp?.presetKey === "ceo" && m.sender === "system"),
  );

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.length, emp?.id]);

  const send = useMutation({
    mutationFn: async (t: string) =>
      api.sendChat({ employeeId: emp?.id ?? 0, text: t }),
    onSuccess: () => {
      setText("");
      void queryClient.invalidateQueries({ queryKey: ["office-state"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal mengirim pesan."),
  });

  if (!emp) return <p className="text-sm text-[var(--dim)]">Belum ada karyawan.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Pilih karyawan untuk chat">
        {data.employees.map((e) => (
          <button
            key={e.id}
            type="button"
            role="tab"
            aria-selected={e.id === emp.id}
            aria-label={`Chat dengan ${e.name}, ${e.role}`}
            onClick={() => setEmployeeId(e.id)}
            className={`flex shrink-0 items-center gap-2 rounded-full py-1.5 pr-3 pl-1.5 text-sm font-semibold ${
              e.id === emp.id
                ? "bg-[#17252b] text-white"
                : "bg-black/5 text-[var(--text)]"
            }`}
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white"
              style={{ backgroundColor: e.color }}
            >
              {e.name.slice(0, 1)}
            </span>
            {e.name}
            <span
              className={`h-2 w-2 rounded-full ${e.status === "working" ? "bg-emerald-400" : "bg-black/25"}`}
            />
          </button>
        ))}
      </div>

      <div className="rounded-2xl bg-black/[0.04] p-3">
        <p className="font-display text-sm font-bold text-[var(--text)]">
          {emp.name} — {emp.role}
        </p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {emp.focus} • {STATUS_LABELS[emp.status] ?? emp.status} • {ZONE_LABELS[emp.zone] ?? emp.zone}
          {emp.bedNumber ? ` • Bed Mess ${emp.bedNumber}` : ""} • {emp.memoryCount} memori pribadi
        </p>
        <p className="mt-1 text-xs text-[var(--dim)] italic">“{emp.catchphrase}”</p>
      </div>

      <div ref={listRef} className="nice-scroll flex max-h-[38dvh] flex-col gap-2 overflow-y-auto pr-1">
        {thread.length === 0 ? (
          <p className="py-4 text-center text-sm text-[var(--dim)]">
            Belum ada percakapan. Sapa {emp.name} duluan yuk.
          </p>
        ) : (
          thread.map((m) => (
            <div
              key={m.id}
              className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm leading-snug ${
                m.sender === "owner"
                  ? "self-end rounded-br-md bg-[var(--accent)] text-white"
                  : m.sender === "system"
                    ? "self-center bg-amber-100 text-amber-900"
                    : "self-start rounded-bl-md bg-white text-[var(--text)] shadow-sm"
              }`}
            >
              {m.sender === "employee" ? (
                <p className="mb-0.5 text-[11px] font-bold" style={{ color: m.employeeColor ?? undefined }}>
                  {m.employeeName}
                </p>
              ) : null}
              <p className="whitespace-pre-wrap">{m.text}</p>
            </div>
          ))
        )}
        {send.isPending ? (
          <p className="flex items-center gap-2 self-start rounded-2xl bg-white px-3 py-2 text-sm text-[var(--dim)] shadow-sm">
            <Loader2 size={14} className="animate-spin" /> {emp.name} sedang mengetik…
          </p>
        ) : null}
      </div>

      {emp.presetKey === "ceo" ? (
        <button
          type="button"
          onClick={onBuatRencana}
          className="flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#17252b] px-3 text-sm font-bold text-white"
        >
          <ClipboardList size={16} /> Buat Rencana Konten Baru
        </button>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) {
            setError("Tulis dulu pesannya.");
            return;
          }
          setError("");
          send.mutate(text.trim());
        }}
        className="flex items-end gap-2"
      >
        <label className="sr-only" htmlFor="chat-input">
          Tulis pesan untuk {emp.name}
        </label>
        <textarea
          id="chat-input"
          {...FIELDS.sendChat.text}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          placeholder={`Cerita ke ${emp.name}…`}
          className="min-h-11 flex-1 resize-none rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--text)]"
        />
        <button
          type="submit"
          disabled={send.isPending}
          aria-label={`Kirim pesan ke ${emp.name}`}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent)] text-white disabled:opacity-50"
        >
          <Send size={18} />
        </button>
      </form>
      {error ? <p className="text-sm font-medium text-rose-700">{error}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plan (RENCANA) form — choices must be locked before anything is created
// ---------------------------------------------------------------------------

function PlanForm({ data, onDone }: { data: State; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [brief, setBrief] = useState("");
  const [format, setFormat] = useState<"teks" | "gambar" | "video" | "landing" | null>(null);
  const [goal, setGoal] = useState<"Reach" | "Relate" | "Revenue" | null>(null);
  const [videoModel, setVideoModel] = useState("");
  const [cta, setCta] = useState("");
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [uploadingDocs, setUploadingDocs] = useState(false);
  const [createdNotes, setCreatedNotes] = useState<string[]>([]);
  const [error, setError] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const plan = await api.createPlan({
        brief: brief.trim(),
        format: format ?? "video",
        goal: goal ?? "Reach",
        videoModel: format === "video" ? videoModel : "",
        cta: cta.trim(),
      });
      // Client documents attach to the new task right away so the first
      // employee step already reads them as the business-data source.
      const notes: string[] = [];
      if (docFiles.length > 0) {
        setUploadingDocs(true);
        for (const file of docFiles) {
          try {
            const result = await uploadAttachmentFile(plan.taskId, file);
            if (result.kind === "pdf") {
              notes.push(
                `"${file.name}": teks terekstrak ${result.extractedChars} karakter, ${result.extractedImages} gambar produk/layanan diekstrak${result.note ? ` — ${result.note}` : ""}`,
              );
            }
          } catch (e) {
            notes.push(
              `"${file.name}" gagal terunggah: ${e instanceof Error ? e.message : "error"} — unggah ulang dari kartu tugasnya.`,
            );
          }
        }
        setUploadingDocs(false);
      }
      return notes;
    },
    onSuccess: (notes) => {
      void queryClient.invalidateQueries({ queryKey: ["office-state"] });
      if (notes.length > 0) {
        // Keep the form open so the extraction report is actually read.
        setCreatedNotes(notes);
      } else {
        onDone();
      }
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal membuat rencana."),
  });

  const readyToCreate =
    brief.trim().length >= 3 &&
    format !== null &&
    goal !== null &&
    (format !== "video" || videoModel !== "");

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-[var(--dim)]">
        Ceritakan brief-nya, lalu kunci pilihan format dan tujuan. Rencana
        berhenti di kartu RENCANA — tim tidak bergerak sebelum kamu ketuk{" "}
        <strong className="text-[var(--text)]">Gas Kerjakan</strong>. Setelah
        itu langkah antara lanjut otomatis antar karyawan; kamu cuma
        approve di review final.
      </p>
      <div>
        <label htmlFor="brief" className="mb-1 block text-sm font-bold text-[var(--text)]">
          Brief konten
        </label>
        <textarea
          id="brief"
          {...FIELDS.createPlan.brief}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          rows={3}
          placeholder="Contoh: Bikin konten soal jasa bikin website untuk UMKM di Batam, tonjolkan proses cepat dan bisa konsultasi dulu…"
          className="w-full resize-none rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
        />
      </div>

      <div>
        <p className="mb-1.5 text-sm font-bold text-[var(--text)]">1) Kunci format dulu</p>
        <div className="grid grid-cols-2 gap-2">
          <SegButton label="Pilih format teks saja" active={format === "teks"} onClick={() => setFormat("teks")}>
            <Type size={16} /> Teks
          </SegButton>
          <SegButton label="Pilih format gambar dengan caption" active={format === "gambar"} onClick={() => setFormat("gambar")}>
            <ImageIcon size={16} /> Gambar
          </SegButton>
          <SegButton label="Pilih format video dengan caption" active={format === "video"} onClick={() => setFormat("video")}>
            <Video size={16} /> Video
          </SegButton>
          <SegButton label="Pilih format landing page HTML siap pakai" active={format === "landing"} onClick={() => setFormat("landing")}>
            <LayoutTemplate size={16} /> Landing Page
          </SegButton>
        </div>
        {format === "landing" ? (
          <p className="mt-1.5 text-xs text-[var(--dim)]">
            Output finalnya satu file HTML mandiri siap pakai untuk website
            UMKM — model hibrida: design system khas BungRahman sebagai
            fondasi, Alya riset referensi desain sesuai niche klien dulu
            (sumbernya dicatat, tanpa menyalin brand orang), lalu tim lanjut
            otomatis antar karyawan dan kamu menilai keseluruhannya di
            review final. Mobile-first dan wajib lolos gerbang QC SEO
            server sebelum statusnya siap: tepat 1 H1, title/meta/canonical,
            og:image + twitter:image, JSON-LD LocalBusiness + FAQPage, alt
            text semua gambar, viewport. Placeholder data bisnis yang masih
            ada membuat statusnya lolos bersyarat/perlu data, bukan siap
            publish. Sepaket judul, keyword, meta description, dan file
            .txt paketnya. Sebutkan nama bisnis, layanan, kota, dan nomor
            WhatsApp di brief kalau sudah ada — atau upload dokumen
            client-nya di bawah.
          </p>
        ) : null}
      </div>

      {format === "video" ? (
        <div>
          <p className="mb-1.5 text-sm font-bold text-[var(--text)]">Model video (wajib dikunci)</p>
          <div className="flex flex-wrap gap-2">
            {data.videoModels.map((m) => (
              <button
                key={m}
                type="button"
                aria-label={`Pilih model video ${m}`}
                aria-pressed={videoModel === m}
                onClick={() => setVideoModel(m)}
                className={`min-h-9 rounded-full px-3 text-sm font-semibold ${
                  videoModel === m ? "bg-[var(--accent-2)] text-white" : "bg-black/5 text-[var(--text)]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          {videoModel === "/motion" ? (
            <p className="mt-1.5 text-xs text-[var(--dim)]">
              /motion tersinkron skill terbaru (d03ab09): intake kode 1–10,
              lalu Gate 1 Story, Gate 2 Character, Gate 3 Storyboard &amp;
              Asset Checklist, Gate 4 Production Spec, caption, dan Review
              CEO kunci Gate 5 — gate antara jalan otomatis antar karyawan,
              berhenti di review final aja. Aset
              topik wajib realistis AI-generated, scene checklist tanpa
              kotak luar (kartu poin melayang + ilustrasi flat-real
              transparan berganti per poin), tanpa musik latar dulu,
              animation principles +
              motion offset berlaku, dan video jadi wajib lolos Gate 5
              Final QC sebelum statusnya siap. Sebut kode pilihanmu di
              brief (mis. 1E 2A 3B) atau kosongkan untuk default.
            </p>
          ) : (
            <p className="mt-1.5 text-xs text-[var(--dim)]">
              /hidup berlaku sebagai QC wajib di semua video: Asset Gate, Isaac Check, Send Check.
            </p>
          )}
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-sm font-bold text-[var(--text)]">2) Tujuan konten</p>
        <div className="flex gap-2">
          {(["Reach", "Relate", "Revenue"] as const).map((g) => (
            <SegButton key={g} label={`Pilih tujuan ${g}`} active={goal === g} onClick={() => setGoal(g)}>
              {g}
            </SegButton>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="cta" className="mb-1 block text-sm font-bold text-[var(--text)]">
          Ajakan bertindak (CTA)
        </label>
        <input
          id="cta"
          {...FIELDS.createPlan.cta}
          value={cta}
          onChange={(e) => setCta(e.target.value)}
          placeholder="Contoh: DM untuk konsultasi gratis"
          className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
        />
      </div>

      <div>
        <p className="mb-1.5 text-sm font-bold text-[var(--text)]">
          3) Dokumen client (opsional)
        </p>
        <AttachmentPicker
          inputId="dokumen-client-rencana"
          files={docFiles}
          onChange={setDocFiles}
          existingCount={0}
          disabled={create.isPending}
        />
        <p className="mt-1 text-xs text-[var(--dim)]">
          Company profile PDF dan/atau gambar produk/layanan/logo calon
          client. Isinya jadi sumber kebenaran data bisnis (nama, kota,
          alamat, WhatsApp, harga) untuk konten, placeholder, dan JSON-LD
          LocalBusiness/FAQ — karyawan tidak mengarang data di luar
          dokumen ini.
        </p>
      </div>

      {(format || goal || videoModel) ? (
        <div>
          <p className="mb-1.5 text-xs font-bold tracking-wide text-[var(--dim)]">PILIHAN TERKUNCI</p>
          <div className="flex flex-wrap gap-1.5">
            {format ? (
              <Chip
                label={`Format: ${format === "video" ? "Video" : format === "gambar" ? "Gambar + caption" : format === "landing" ? "Landing Page" : "Teks"}`}
                onRemove={() => { setFormat(null); setVideoModel(""); }}
              />
            ) : null}
            {videoModel ? <Chip label={`Model: ${videoModel}`} onRemove={() => setVideoModel("")} /> : null}
            {goal ? <Chip label={`Tujuan: ${goal}`} onRemove={() => setGoal(null)} /> : null}
          </div>
        </div>
      ) : null}

      {error ? <p className="text-sm font-medium text-rose-700">{error}</p> : null}
      {createdNotes.length > 0 ? (
        <div className="rounded-xl bg-teal-50 p-3 text-sm text-teal-950">
          <p className="font-bold">Kartu RENCANA dibuat, dokumen client terpasang:</p>
          <ul className="mt-1 list-disc pl-5">
            {createdNotes.map((note, i) => (
              <li key={i}>{note}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onDone}
            className="mt-2 flex min-h-10 items-center justify-center rounded-xl bg-teal-700 px-4 font-bold text-white"
          >
            Tutup — lihat kartu tugasnya
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={!readyToCreate || create.isPending}
          onClick={() => {
            if (!readyToCreate) {
              setError("Lengkapi brief, format, tujuan, dan model video (kalau format video) dulu.");
              return;
            }
            setError("");
            create.mutate();
          }}
          className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 font-display text-base font-extrabold text-white disabled:opacity-45"
        >
          {create.isPending ? <Loader2 size={18} className="animate-spin" /> : <ClipboardList size={18} />}
          {uploadingDocs
            ? "Mengunggah dokumen client…"
            : docFiles.length > 0
              ? `Buat Kartu RENCANA + upload ${docFiles.length} dokumen`
              : "Buat Kartu RENCANA"}
        </button>
      )}
      <p className="text-center text-xs text-[var(--dim)]">
        Belum ada pekerjaan yang dibuat sebelum format dipilih — dan tidak ada
        yang diposting sebelum persetujuanmu.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Task card + auto chain controls (approval only at the final review)
// ---------------------------------------------------------------------------

function TaskCard({ task }: { task: Task }) {
  const queryClient = useQueryClient();
  const [showOutput, setShowOutput] = useState(true);
  const [showPackage, setShowPackage] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [docNote, setDocNote] = useState("");
  const [docBusy, setDocBusy] = useState(false);
  const [revisionNote, setRevisionNote] = useState(
    task.productRevisionNote ?? "",
  );
  const [revisionDirty, setRevisionDirty] = useState(false);
  useEffect(() => {
    if (!revisionDirty) setRevisionNote(task.productRevisionNote ?? "");
  }, [task.productRevisionNote, revisionDirty]);

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["office-state"] });
  const opts = {
    onSuccess: invalidate,
    onError: (e: Error) => setError(e.message),
  };
  // Auto chain (owner rule 2026-12-13): after Gas Kerjakan the steps run
  // automatically between employees until the final review — the owner
  // never approves intermediate steps. This loop calls submitStep once
  // per step and stops at the final review; closing the page mid-chain
  // is safe, the background worker picks the chain up from there.
  const [chaining, setChaining] = useState(false);
  const chainingRef = useRef(false);
  const stopChainRef = useRef(false);
  const runChain = async () => {
    if (chainingRef.current) return;
    chainingRef.current = true;
    stopChainRef.current = false;
    setChaining(true);
    setError("");
    try {
      for (let i = 0; i < 40; i += 1) {
        if (stopChainRef.current) break;
        try {
          const res = await api.submitStep({ taskId: task.id });
          invalidate();
          if (res.isFinalReview) break;
        } catch (e) {
          const message = e instanceof Error ? e.message : "";
          // Another runner (background worker) is on this step: wait
          // and keep following the chain instead of erroring out.
          if (message.includes("sedang dikerjakan tim")) {
            invalidate();
            await new Promise((r) => setTimeout(r, 12000));
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      if (!stopChainRef.current) {
        setError(e instanceof Error ? e.message : "Rantai otomatis berhenti karena error.");
      }
    } finally {
      chainingRef.current = false;
      setChaining(false);
      invalidate();
    }
  };
  const gasAndRun = async () => {
    setError("");
    try {
      await api.gasKerjakan({ taskId: task.id });
      invalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memulai tugas.");
      return;
    }
    // Resuming a task held at the final review: nothing to run, the
    // owner is back at the one approval stop.
    const cur = task.steps[task.currentStep];
    if (task.status === "ditahan" && cur?.status === "menunggu_review") return;
    await runChain();
  };
  const redoAndRun = async () => {
    setError("");
    try {
      await api.redoStep({ taskId: task.id });
      invalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengulangi langkah.");
      return;
    }
    await runChain();
  };
  const approve = useMutation({ mutationFn: async () => api.approveStep({ taskId: task.id }), ...opts });
  const hold = useMutation({ mutationFn: async () => api.holdTask({ taskId: task.id }), ...opts });
  const cancel = useMutation({ mutationFn: async () => api.cancelTask({ taskId: task.id }), ...opts });
  const revise = useMutation({
    mutationFn: async (n: string) => api.reviseStep({ taskId: task.id, note: n }),
    onSuccess: () => {
      setReviseOpen(false);
      setNote("");
      invalidate();
      // Redo the final review right away; it stops at the final review
      // again for the owner's verdict.
      void runChain();
    },
    onError: (e: Error) => setError(e.message),
  });
  const produce = useMutation({
    mutationFn: async (force: boolean) =>
      api.produceProduct({
        taskId: task.id,
        force,
        revisionNote: task.format === "gambar" ? revisionNote : undefined,
      }),
    onSuccess: () => {
      setConfirmRegen(false);
      setRevisionDirty(false);
      setError("");
    },
    onError: (e: Error) => setError(e.message),
    onSettled: invalidate,
  });

  // `busy` covers one-shot mutations. The auto chain (`chaining`) is
  // separate so Tahan Dulu / Batalkan stay tappable while it runs.
  const busy =
    approve.isPending || hold.isPending || cancel.isPending ||
    revise.isPending || produce.isPending;
  const current = task.steps[task.currentStep];
  const isLastStep = task.currentStep >= task.steps.length - 1;
  const st =
    task.status === "selesai"
      ? {
          label:
            task.productStatus === "siap"
              ? "Selesai — produk jadi siap"
              : task.productStatus === "lolos_bersyarat"
                ? "Selesai — lolos bersyarat, perlu data bisnis"
                : task.productStatus === "proses"
                  ? "Selesai — produk diproduksi"
                  : task.productStatus === "perlu_revisi"
                    ? "Selesai — perlu revisi (QC belum lolos)"
                    : task.productStatus === "gagal"
                      ? "Selesai — produksi gagal"
                      : "Selesai — produk belum diproduksi",
          cls:
            task.productStatus === "gagal"
              ? "bg-rose-100 text-rose-900"
              : task.productStatus === "perlu_revisi" ||
                  task.productStatus === "lolos_bersyarat"
                ? "bg-amber-100 text-amber-900"
                : "bg-teal-100 text-teal-900",
        }
      : (TASK_STATUS[task.status] ?? { label: task.status, cls: "bg-slate-200 text-slate-800" });
  const pkgText = task.packageJson ? packageToText(task) : "";
  const isMotion = task.format === "video" && task.videoModel === "/motion";
  const productExt = task.productContentType?.includes("png")
    ? "png"
    : task.productContentType?.includes("webp")
      ? "webp"
      : task.productContentType?.includes("webm")
        ? "webm"
        : task.productKind === "video"
          ? "mp4"
          : task.productKind === "landing"
            ? "html"
            : "jpg";
  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setError("Gagal menyalin otomatis — salin manual dari teksnya ya.");
    }
  };

  const btn =
    "flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold disabled:opacity-50";

  const uploadDocs = async () => {
    if (docFiles.length === 0 || docBusy) return;
    setDocBusy(true);
    setDocNote("");
    const notes: string[] = [];
    for (const file of docFiles) {
      try {
        const result = await uploadAttachmentFile(task.id, file);
        notes.push(
          result.kind === "pdf"
            ? `"${file.name}" terunggah: teks terekstrak ${result.extractedChars} karakter, ${result.extractedImages} gambar produk/layanan diekstrak${result.note ? ` — ${result.note}` : ""}.`
            : `"${file.name}" terunggah.`,
        );
      } catch (e) {
        notes.push(
          `"${file.name}" gagal: ${e instanceof Error ? e.message : "error tidak diketahui"}`,
        );
      }
    }
    setDocFiles([]);
    setDocNote(notes.join(" "));
    setDocBusy(false);
    invalidate();
  };

  const deleteDoc = async (attachmentId: number, fileName: string) => {
    try {
      await api.deleteTaskAttachment({ attachmentId });
      setDocNote(`"${fileName}" dihapus dari tugas ini.`);
      invalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus dokumen.");
    }
  };

  const revisionField =
    task.format === "gambar" ? (
      <div>
        <label
          htmlFor={`revision-note-${task.id}`}
          className="text-[11px] font-bold tracking-wide text-teal-800 uppercase"
        >
          Catatan revisi pemilik (opsional)
        </label>
        <textarea
          id={`revision-note-${task.id}`}
          {...FIELDS.produceProduct.revisionNote}
          value={revisionNote}
          onChange={(e) => {
            setRevisionNote(e.target.value);
            setRevisionDirty(true);
          }}
          rows={3}
          placeholder="Contoh: panel navy gelap solid, tanpa bayangan pohon, panah bawah tepat satu…"
          className="mt-1 w-full resize-none rounded-xl border border-teal-200 bg-white p-2.5 text-sm text-[var(--text)]"
        />
        <p className="mt-1 text-xs text-teal-900/80">
          Diteruskan persis (verbatim) ke prompt gambar sebagai prioritas
          tertinggi, mengalahkan storyboard. Gambar final wajib
          fotorealistik kayak foto asli (bukan animasi/ilustrasi) dan wajib
          lolos checklist QC visual — termasuk poin fotorealisme — sebelum
          statusnya siap. Kosongkan untuk menghapus catatan tersimpan.
        </p>
      </div>
    ) : null;

  const qc = task.productQc;
  const isLanding = task.format === "landing";
  const qcSummary =
    (task.format === "gambar" || isMotion || isLanding) && qc && (qc.items.length > 0 || qc.checklist.length > 0) ? (
      <div className="rounded-xl bg-white p-3">
        <p className="text-[11px] font-bold tracking-wide text-teal-800 uppercase">
          {isMotion
            ? "Gate 5 Final QC /motion"
            : isLanding
              ? "Gerbang QC SEO landing page"
              : "Gerbang QC visual"}
          {qc.status === "lolos"
            ? ` — lolos ${qc.items.filter((i) => i.pass).length}/${qc.checklist.length} poin (${qc.attempts} percobaan)`
            : qc.status === "lolos_bersyarat"
              ? ` — lolos ${qc.items.filter((i) => i.pass).length}/${qc.checklist.length} poin, bersyarat placeholder data bisnis`
              : qc.status === "perlu_revisi"
                ? ` — belum lolos (${qc.attempts} percobaan)`
                : " — sedang diperiksa"}
        </p>
        {isLanding && qc.placeholders.length > 0 ? (
          <div className="mt-1.5 rounded-lg bg-amber-50 p-2 text-sm text-amber-950">
            <p className="font-bold">
              Placeholder yang wajib diganti data asli sebelum publish:
            </p>
            <ul className="mt-0.5 list-disc pl-5">
              {qc.placeholders.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <ul className="nice-scroll mt-1.5 flex max-h-56 flex-col gap-1.5 overflow-y-auto text-sm">
          {(qc.items.length > 0
            ? qc.items
            : qc.checklist.map((label) => ({ label, pass: false, note: "" }))
          ).map((item, i) => (
            <li key={i} className="flex items-start gap-1.5">
              {qc.items.length === 0 ? (
                <Clock3 size={15} className="mt-0.5 shrink-0 text-amber-600" />
              ) : item.pass ? (
                <Check size={15} className="mt-0.5 shrink-0 text-emerald-600" />
              ) : (
                <X size={15} className="mt-0.5 shrink-0 text-rose-600" />
              )}
              <span className="text-[var(--text)]">
                {item.label}
                {item.note ? (
                  <span className="block text-xs text-[var(--dim)]">{item.note}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <article className="rounded-2xl border border-[var(--border)] bg-white p-3.5 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-display text-[15px] leading-snug font-bold text-[var(--text)]">
          {task.title}
        </h3>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>
          {st.label}
        </span>
      </div>
      <p className="mt-1 line-clamp-2 text-sm text-[var(--dim)]">{task.brief}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Chip label={`Format: ${task.format === "video" ? `Video ${task.videoModel}` : task.format === "gambar" ? "Gambar + caption" : task.format === "landing" ? "Landing Page" : "Teks"}`} />
        <Chip label={`Tujuan: ${task.goal}`} />
        {task.cta ? <Chip label={`CTA: ${task.cta}`} /> : null}
        {isMotion ? <Chip label="Skill /motion d03ab09 tersinkron — Gate 1–5" /> : null}
        {task.status === "rencana" || task.status === "berjalan" || task.status === "ditahan" ? (
          <Chip label="Auto antar karyawan — berhenti di review final" />
        ) : null}
      </div>

      <ol className="mt-3 flex flex-col gap-1.5">
        {task.steps.map((s) => (
          <li
            key={s.id}
            className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${
              s.stepIndex === task.currentStep && task.status === "berjalan"
                ? "bg-amber-50 font-semibold text-[var(--text)]"
                : "text-[var(--dim)]"
            }`}
          >
            {s.status === "selesai" ? (
              <Check size={15} className="shrink-0 text-emerald-600" />
            ) : s.status === "menunggu_review" ? (
              <Clock3 size={15} className="shrink-0 text-amber-600" />
            ) : s.status === "proses" ? (
              <Loader2 size={15} className="shrink-0 animate-spin text-[var(--accent-2)]" />
            ) : (
              <span className="h-[15px] w-[15px] shrink-0 rounded-full border-2 border-black/20" />
            )}
            <span className="flex-1">
              {s.name}
              {s.employeeName ? <span className="font-normal text-[var(--dim)]"> — {s.employeeName}</span> : null}
            </span>
            <span className="text-[11px]">{STEP_STATUS[s.status] ?? s.status}</span>
          </li>
        ))}
      </ol>

      <section
        aria-label="Dokumen client"
        className="mt-3 rounded-2xl border border-teal-200 bg-teal-50/60 p-3"
      >
        <h4 className="font-display flex items-center gap-1.5 text-sm font-extrabold text-teal-950">
          <Paperclip size={16} className="text-teal-700" /> Dokumen Client
          {task.attachments.length > 0 ? ` (${task.attachments.length})` : ""}
        </h4>
        <p className="mt-1 text-xs text-teal-950/80">
          Company profile PDF dan/atau gambar produk/layanan/logo calon
          client. Isinya sumber kebenaran data bisnis untuk karyawan
          (konten, placeholder, JSON-LD LocalBusiness/FAQ) dan aset visual
          produk akhir.
        </p>
        {task.attachments.length > 0 ? (
          <ul className="mt-2 flex flex-col gap-1.5">
            {task.attachments.map((att) => (
              <li key={att.id} className="rounded-xl bg-white px-2.5 py-2">
                <div className="flex items-center gap-2">
                  {att.kind === "pdf" ? (
                    <FileText size={16} className="shrink-0 text-rose-600" />
                  ) : att.url ? (
                    <img
                      src={att.url}
                      alt={`Pratinjau ${att.fileName}`}
                      className="h-9 w-9 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <ImageIcon size={16} className="shrink-0 text-teal-700" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--text)]">
                      {att.fileName}
                    </p>
                    <p className="text-xs text-[var(--dim)]">
                      {att.kind === "pdf"
                        ? `PDF${att.pageCount ? ` ${att.pageCount} halaman` : ""} • teks terekstrak ${att.extractedChars} karakter`
                        : att.kind === "gambar_pdf"
                          ? "Gambar hasil ekstrak PDF client"
                          : "Gambar client"}{" "}
                      • {formatBytes(att.sizeBytes)}
                    </p>
                  </div>
                  {att.url ? (
                    <a
                      href={att.url}
                      download={att.fileName}
                      aria-label={`Unduh ${att.fileName}`}
                      className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg text-teal-800 hover:bg-teal-50"
                    >
                      <Download size={15} />
                    </a>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Hapus dokumen ${att.fileName}`}
                    onClick={() => void deleteDoc(att.id, att.fileName)}
                    className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                {att.kind === "pdf" && att.textPreview ? (
                  <details className="mt-1.5">
                    <summary className="cursor-pointer text-xs font-bold text-teal-800">
                      Lihat teks terekstrak dari PDF ini
                    </summary>
                    <div className="nice-scroll mt-1 max-h-40 overflow-y-auto rounded-lg bg-[#f7f5ef] p-2 text-xs whitespace-pre-wrap text-[var(--text)]">
                      {att.textPreview}
                      {att.extractedChars > att.textPreview.length
                        ? `\n… (total ${att.extractedChars} karakter terbaca karyawan)`
                        : ""}
                    </div>
                  </details>
                ) : att.kind === "pdf" ? (
                  <p className="mt-1 text-xs font-medium text-amber-800">
                    Teks PDF ini tidak terbaca (kemungkinan hasil scan tanpa
                    lapisan teks) — data bisnisnya belum bisa dipakai
                    karyawan. Unggah gambar produk/layanannya terpisah bila
                    perlu.
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-sm text-[var(--dim)]">
            Belum ada dokumen client di tugas ini.
          </p>
        )}
        <div className="mt-2">
          <AttachmentPicker
            inputId={`dokumen-client-${task.id}`}
            files={docFiles}
            onChange={setDocFiles}
            existingCount={
              task.attachments.filter((a) => a.kind !== "gambar_pdf").length
            }
            disabled={docBusy}
          />
          {docFiles.length > 0 ? (
            <button
              type="button"
              disabled={docBusy}
              onClick={() => void uploadDocs()}
              className={`${btn} mt-2 w-full bg-teal-700 text-white`}
            >
              {docBusy ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Upload size={16} />
              )}
              {docBusy
                ? "Mengunggah + mengekstrak dokumen…"
                : `Upload ${docFiles.length} dokumen ke tugas ini`}
            </button>
          ) : null}
          {docNote ? (
            <p className="mt-1.5 text-sm font-medium text-teal-950">{docNote}</p>
          ) : null}
        </div>
      </section>

      {task.steps.some((s) => s.status === "selesai" && s.output) ? (
        <div className="mt-2 flex flex-col gap-1.5">
          <p className="text-xs font-bold text-[var(--dim)]">
            Hasil langkah yang sudah selesai otomatis — ketuk untuk membaca
            sebelum review final:
          </p>
          {task.steps
            .filter((s) => s.status === "selesai" && s.output)
            .map((s) => (
              <details key={s.id} className="rounded-xl bg-[#f7f5ef] px-3 py-2">
                <summary className="cursor-pointer text-sm font-bold text-[var(--accent-2)]">
                  {s.name}
                  {s.employeeName ? ` — ${s.employeeName}` : ""}
                </summary>
                <div className="nice-scroll mt-2 max-h-64 overflow-y-auto text-sm whitespace-pre-wrap text-[var(--text)]">
                  {s.output}
                </div>
              </details>
            ))}
        </div>
      ) : null}

      {task.status === "selesai" ? (
        <section
          aria-label="Produk jadi"
          className="mt-3 rounded-2xl border border-teal-200 bg-teal-50/70 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-display flex items-center gap-1.5 text-sm font-extrabold text-teal-950">
              <Sparkles size={16} className="text-teal-700" /> Produk Jadi
            </h4>
            <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-teal-900">
              {task.productStatus === "siap"
                ? task.productKind === "landing"
                  ? "Lolos gerbang SEO — siap diunduh"
                  : "Siap posting"
                : task.productStatus === "lolos_bersyarat"
                  ? "Lolos bersyarat — perlu data, belum siap publish"
                  : task.productStatus === "proses"
                    ? "Sedang diproduksi"
                    : task.productStatus === "perlu_revisi"
                      ? isLanding
                        ? "Perlu revisi — gerbang SEO belum lolos"
                        : "Perlu revisi — QC belum lolos"
                      : task.productStatus === "gagal"
                        ? "Produksi gagal"
                        : "Belum diproduksi"}
            </span>
          </div>

          {task.productStatus === "siap" ||
          task.productStatus === "lolos_bersyarat" ||
          task.productStatus === "perlu_revisi" ? (
            <div className="mt-2 flex flex-col gap-2">
              {task.productStatus === "lolos_bersyarat" ? (
                <div className="rounded-xl bg-amber-100 p-3 text-sm font-medium text-amber-950">
                  Landing page ini <strong>lolos gerbang QC SEO</strong>{" "}
                  (H1 tunggal, title/meta/canonical, og:image +
                  twitter:image, JSON-LD LocalBusiness + FAQPage, alt text,
                  viewport), tapi statusnya{" "}
                  <strong>lolos bersyarat / perlu data</strong> —{" "}
                  <strong>belum siap publish</strong> karena placeholder
                  data bisnis di bawah masih harus diganti data asli (dari
                  dokumen client atau brief) dan checklist sebelum publish
                  di dalam file dicek. Upload dokumen client-nya di bagian
                  Dokumen Client lalu produksi ulang supaya placeholder-nya
                  terisi data asli.
                </div>
              ) : null}
              {task.productStatus === "perlu_revisi" ? (
                <div className="rounded-xl bg-amber-100 p-3 text-sm font-medium text-amber-950">
                  {isMotion
                    ? "Gate 5 QC /motion"
                    : isLanding
                      ? "Gerbang QC SEO landing page"
                      : "QC visual"}{" "}
                  belum lolos
                  {isLanding ? "" : " setelah produksi ulang otomatis"}, jadi{" "}
                  {isMotion
                    ? "video ini"
                    : isLanding
                      ? "landing page ini"
                      : "gambar ini"}{" "}
                  <strong>
                    {isLanding ? "belum siap publish" : "belum siap posting"}
                  </strong>
                  . Poin yang gagal:
                  <ul className="mt-1 list-disc pl-5">
                    {(qc?.failed.length
                      ? qc.failed
                      : [task.productError ?? "Lihat checklist QC di bawah."]
                    ).map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                  {isMotion
                    ? "Revisi lewat langkah gate terkait atau produksi ulang setelah perbaikan."
                    : isLanding
                      ? "Produksi ulang di bawah — tim wajib melengkapi poin yang kurang (LocalBusiness/FAQPage JSON-LD, og:image, dll.) sebelum statusnya siap."
                      : "Tulis catatan revisi di kolom bawah lalu produksi ulang."}
                </div>
              ) : null}
              {task.productKind === "gambar" && task.productUrl ? (
                <img
                  src={task.productUrl}
                  alt={task.productTitle ?? `Gambar final ${task.title}`}
                  className="max-h-[440px] w-full rounded-xl bg-black/5 object-contain"
                />
              ) : null}
              {task.productKind === "video" && task.productUrl ? (
                <video
                  src={task.productUrl}
                  controls
                  playsInline
                  aria-label={task.productTitle ?? `Video final ${task.title}`}
                  className="max-h-[440px] w-full rounded-xl bg-black object-contain"
                />
              ) : null}
              {task.productKind === "landing" && task.productUrl ? (
                <iframe
                  src={task.productUrl}
                  title={task.productTitle ?? `Pratinjau landing page ${task.title}`}
                  sandbox=""
                  className="h-[480px] w-full rounded-xl border border-teal-200 bg-white"
                />
              ) : null}
              {task.productTitle ? (
                <div>
                  <p className="text-[11px] font-bold tracking-wide text-teal-800 uppercase">
                    {task.productKind === "landing" ? "Judul (Title Tag)" : "Judul"}
                  </p>
                  <p className="font-display text-[15px] leading-snug font-bold text-[var(--text)]">
                    {task.productTitle}
                  </p>
                </div>
              ) : null}
              {task.productKeywords ? (
                <div>
                  <p className="text-[11px] font-bold tracking-wide text-teal-800 uppercase">Keyword</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {task.productKeywords.split(",").map((k) => (
                      <span
                        key={k.trim()}
                        className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-teal-900"
                      >
                        {k.trim()}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
              {task.productDescription ? (
                <div>
                  <p className="text-[11px] font-bold tracking-wide text-teal-800 uppercase">
                    {task.productKind === "landing" ? "Meta Description" : "Deskripsi / Caption"}
                  </p>
                  <div className="nice-scroll mt-1 max-h-52 overflow-y-auto rounded-xl bg-white p-3 text-sm whitespace-pre-wrap text-[var(--text)]">
                    {task.productDescription}
                  </div>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {task.productUrl ? (
                  <a
                    href={task.productUrl}
                    download={`produk-jadi-${task.id}.${productExt}`}
                    className={`${btn} flex-1 bg-teal-700 text-white`}
                  >
                    <Download size={16} />{" "}
                    {task.productKind === "landing"
                      ? "Unduh Landing Page (.html)"
                      : "Unduh Produk Jadi"}
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      downloadText(
                        `produk-jadi-${task.id}.txt`,
                        [
                          `Judul: ${task.productTitle ?? "-"}`,
                          `Keyword: ${task.productKeywords ?? "-"}`,
                          "",
                          task.productDescription ?? "",
                        ].join("\n"),
                      )
                    }
                    className={`${btn} flex-1 bg-teal-700 text-white`}
                  >
                    <Download size={16} /> Unduh Produk Jadi (.txt)
                  </button>
                )}
                {task.productTitle ? (
                  <button
                    type="button"
                    onClick={() => void copyText("judul", task.productTitle ?? "")}
                    className={`${btn} bg-white text-teal-900`}
                  >
                    {copied === "judul" ? <Check size={15} /> : <Copy size={15} />}
                    {copied === "judul" ? "Judul tersalin" : "Salin Judul"}
                  </button>
                ) : null}
                {task.productKeywords ? (
                  <button
                    type="button"
                    onClick={() => void copyText("keyword", task.productKeywords ?? "")}
                    className={`${btn} bg-white text-teal-900`}
                  >
                    {copied === "keyword" ? <Check size={15} /> : <Copy size={15} />}
                    {copied === "keyword" ? "Keyword tersalin" : "Salin Keyword"}
                  </button>
                ) : null}
                {task.productDescription ? (
                  <button
                    type="button"
                    onClick={() => void copyText("deskripsi", task.productDescription ?? "")}
                    className={`${btn} bg-white text-teal-900`}
                  >
                    {copied === "deskripsi" ? <Check size={15} /> : <Copy size={15} />}
                    {copied === "deskripsi" ? "Deskripsi tersalin" : "Salin Deskripsi"}
                  </button>
                ) : null}
              </div>
              {qcSummary}
              {revisionField}
              {confirmRegen ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-sm text-amber-900">
                  <span className="flex-1 font-semibold">
                    Produksi ulang? File produk yang sekarang akan diganti;
                    judul, keyword, dan deskripsi tetap persis.
                    {task.format === "gambar"
                      ? " Gambar baru wajib lolos QC visual sebelum statusnya siap."
                      : isMotion
                        ? " Video /motion baru wajib lolos Gate 5 Final QC sebelum statusnya siap."
                        : isLanding
                          ? " Landing page baru wajib lolos gerbang QC SEO (LocalBusiness+FAQPage JSON-LD, og:image, dll.) sebelum statusnya siap; placeholder data bisnis yang masih ada membuatnya lolos bersyarat."
                          : ""}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => produce.mutate(true)}
                    className={`${btn} bg-amber-500 text-white`}
                  >
                    {produce.isPending ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                    Ya, produksi ulang
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmRegen(false)}
                    className={`${btn} bg-white text-amber-900`}
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmRegen(true)}
                  className="self-start text-sm font-bold text-teal-800 underline-offset-2 hover:underline"
                >
                  Produksi ulang produk jadi
                </button>
              )}
            </div>
          ) : task.productStatus === "proses" ? (
            <div className="mt-2 flex flex-col gap-2">
              <p className="flex items-center gap-2 text-sm font-medium text-teal-950">
                <Loader2 size={16} className="shrink-0 animate-spin text-teal-700" />
                {isMotion
                  ? "Video /motion sedang diproduksi tim mengikuti Gate 4 spec dan wajib lolos Gate 5 Final QC di bawah sebelum statusnya siap (gagal QC = render ulang otomatis maksimal 2 kali). Judul, keyword, dan deskripsi tetap persis."
                  : task.format === "video"
                    ? "Video final sedang diproduksi tim — judul, keyword, dan deskripsinya sudah disiapkan, file videonya muncul di sini begitu jadi."
                  : task.format === "landing"
                    ? "File HTML landing page sedang diproduksi tim dan wajib lolos gerbang QC SEO di bawah sebelum statusnya siap (H1 tunggal, title/meta/canonical, og:image + twitter:image, JSON-LD LocalBusiness + FAQPage, alt text, viewport; placeholder data bisnis yang masih ada = lolos bersyarat, belum siap publish). Judul/title tag, keyword, dan meta description-nya sudah siap di bawah; pratinjau + unduhan .html-nya muncul di sini begitu jadi."
                    : task.format === "gambar"
                      ? "Gambar final sedang diproduksi tim dan wajib lolos gerbang QC visual di bawah sebelum statusnya siap (gagal QC = produksi ulang otomatis maksimal 2 kali). Judul, keyword, dan deskripsi tetap persis."
                      : "Produk jadi sedang diproduksi tim…"}
              </p>
              {task.productTitle ? (
                <p className="text-sm text-[var(--text)]">
                  <span className="font-bold">Judul:</span> {task.productTitle}
                </p>
              ) : null}
              {task.productKeywords ? (
                <p className="text-sm text-[var(--text)]">
                  <span className="font-bold">Keyword:</span> {task.productKeywords}
                </p>
              ) : null}
              {task.productDescription ? (
                <p className="text-sm text-[var(--text)]">
                  <span className="font-bold">
                    {task.format === "landing" ? "Meta Description:" : "Deskripsi:"}
                  </span>{" "}
                  {task.productDescription}
                </p>
              ) : null}
              {qcSummary}
              {revisionField}
              <button
                type="button"
                disabled={busy}
                onClick={() => produce.mutate(true)}
                className="self-start text-sm font-bold text-teal-800 underline-offset-2 hover:underline"
              >
                {produce.isPending ? "Memulai ulang produksi…" : "Paksa ulangi produksi"}
              </button>
            </div>
          ) : (
            <div className="mt-2 flex flex-col gap-2">
              <p className="text-sm font-medium text-teal-950">
                {task.productStatus === "gagal"
                  ? `Produksi produk jadinya gagal${task.productError ? `: ${task.productError}` : "."}`
                  : "Semua langkah sudah disetujui, tapi produk jadinya belum diproduksi."}{" "}
                Ketuk tombol di bawah — kantor memproduksi file finalnya sepaket
                judul, keyword, dan deskripsi siap pakai.
              </p>
              {qcSummary}
              {revisionField}
              <button
                type="button"
                disabled={busy}
                onClick={() => produce.mutate(false)}
                className={`${btn} bg-teal-700 text-white`}
              >
                {produce.isPending ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Sparkles size={16} />
                )}
                {produce.isPending
                  ? "Memproduksi produk jadi…"
                  : task.productStatus === "gagal"
                    ? "Coba Produksi Lagi"
                    : "Produksi Produk Jadi"}
              </button>
            </div>
          )}
        </section>
      ) : null}

      {current?.status === "menunggu_review" && current.output ? (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowOutput((v) => !v)}
            aria-expanded={showOutput}
            className="flex min-h-9 items-center gap-1 text-sm font-bold text-[var(--accent-2)]"
          >
            <ChevronDown size={16} className={`transition ${showOutput ? "rotate-180" : ""}`} />
            Hasil “{current.name}” dari {current.employeeName ?? "tim"}
          </button>
          {showOutput ? (
            <div className="nice-scroll max-h-64 overflow-y-auto rounded-xl bg-[#f7f5ef] p-3 text-sm whitespace-pre-wrap text-[var(--text)]">
              {current.output}
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="mt-2 text-sm font-medium text-rose-700">{error}</p> : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {task.status === "rencana" ? (
          <>
            <button type="button" disabled={busy || chaining} onClick={() => void gasAndRun()} className={`${btn} flex-1 bg-[var(--accent)] text-white`}>
              {chaining ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
              {chaining ? "Tim jalan otomatis…" : "Gas Kerjakan — Auto sampai Review Final"}
            </button>
            <button type="button" disabled={busy} onClick={() => { stopChainRef.current = true; cancel.mutate(); }} className={`${btn} bg-rose-50 text-rose-700`}>
              <X size={16} /> Batalkan Rantai
            </button>
          </>
        ) : null}

        {task.status === "berjalan" && current?.status === "proses" ? (
          <>
            <button type="button" disabled={busy || chaining} onClick={() => void runChain()} className={`${btn} flex-1 bg-[var(--accent-2)] text-white`}>
              {chaining ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              {chaining
                ? `Tim jalan otomatis — ${current.name}…`
                : "Jalankan Otomatis sampai Review Final"}
            </button>
            <button type="button" disabled={busy} onClick={() => { stopChainRef.current = true; hold.mutate(); }} className={`${btn} bg-slate-100 text-slate-800`}>
              <Pause size={16} /> Tahan Dulu
            </button>
            <button type="button" disabled={busy} onClick={() => { stopChainRef.current = true; cancel.mutate(); }} className={`${btn} bg-rose-50 text-rose-700`}>
              <X size={16} /> Batalkan
            </button>
          </>
        ) : null}

        {task.status === "berjalan" && current?.status === "menunggu_review" && !isLastStep ? (
          <>
            <button type="button" disabled={busy || chaining} onClick={() => void runChain()} className={`${btn} flex-1 bg-[var(--accent-2)] text-white`}>
              {chaining ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              {chaining ? "Tim jalan otomatis…" : "Lanjutkan Otomatis sampai Review Final"}
            </button>
            <button type="button" disabled={busy} onClick={() => { stopChainRef.current = true; hold.mutate(); }} className={`${btn} bg-slate-100 text-slate-800`}>
              <Pause size={16} /> Tahan Dulu
            </button>
          </>
        ) : null}

        {task.status === "berjalan" && current?.status === "menunggu_review" && isLastStep ? (
          <>
            <button type="button" disabled={busy || chaining} onClick={() => approve.mutate()} className={`${btn} flex-1 bg-emerald-600 text-white`}>
              {approve.isPending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Check size={16} />
              )}
              {approve.isPending
                ? "Memproduksi produk jadi…"
                : "OK Lanjut — Produksi Produk Jadi"}
            </button>
            <button type="button" disabled={busy || chaining} onClick={() => setReviseOpen((v) => !v)} className={`${btn} bg-amber-100 text-amber-900`}>
              <Pencil size={16} /> Revisi
            </button>
            <button type="button" disabled={busy || chaining} onClick={() => void redoAndRun()} className={`${btn} bg-slate-100 text-slate-800`}>
              <RotateCcw size={16} /> Ulangi
            </button>
            <button type="button" disabled={busy} onClick={() => { stopChainRef.current = true; hold.mutate(); }} className={`${btn} bg-slate-100 text-slate-800`}>
              <Pause size={16} /> Tahan Dulu
            </button>
          </>
        ) : null}

        {task.status === "ditahan" ? (
          <>
            <button type="button" disabled={busy || chaining} onClick={() => void gasAndRun()} className={`${btn} flex-1 bg-[var(--accent)] text-white`}>
              {chaining ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
              {chaining ? "Tim jalan otomatis…" : "Lanjutkan — Auto sampai Review Final"}
            </button>
            <button type="button" disabled={busy} onClick={() => { stopChainRef.current = true; cancel.mutate(); }} className={`${btn} bg-rose-50 text-rose-700`}>
              <X size={16} /> Batalkan Rantai
            </button>
          </>
        ) : null}

        {task.status === "selesai" && pkgText ? (
          <>
            <button
              type="button"
              onClick={() => downloadText(`paket-konten-${task.id}.txt`, pkgText)}
              className={`${btn} flex-1 bg-[#17252b] text-white`}
            >
              <Download size={16} /> Unduh Paket Konten (.txt)
            </button>
            <button type="button" onClick={() => setShowPackage((v) => !v)} className={`${btn} bg-black/5 text-[var(--text)]`}>
              {showPackage ? "Tutup" : "Lihat"} Paket (.txt)
            </button>
          </>
        ) : null}
      </div>

      {task.status === "berjalan" && current?.status === "menunggu_review" && isLastStep ? (
        <p className="mt-2 rounded-xl bg-teal-50 p-2.5 text-xs leading-relaxed font-medium text-teal-950">
          Ini satu-satunya persetujuanmu di rantai ini — langkah antara tadi
          jalan otomatis antar karyawan. Begitu kamu ketuk OK Lanjut, kantor langsung
          memproduksi <strong>produk jadi</strong> — file {task.format === "landing" ? "HTML landing page" : task.format} final
          sepaket judul, keyword, dan deskripsi siap pakai. File .txt paket
          kontennya tetap ikut.
          {isMotion
            ? " Video /motion-nya dirender mengikuti Gate 4 spec dan wajib lolos Gate 5 Final QC sebelum statusnya siap; setelah jadi, pilihan kirimnya Kirim ke Paham60Detik / Kirim ke Roblox / Jangan kirim."
            : ""}{" "}
          Belum ada yang diposting; posting tetap keputusanmu.
        </p>
      ) : null}

      {reviseOpen && current?.status === "menunggu_review" && isLastStep ? (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!note.trim()) {
              setError("Tulis dulu catatan revisinya.");
              return;
            }
            setError("");
            revise.mutate(note.trim());
          }}
        >
          <label htmlFor={`revise-${task.id}`} className="text-sm font-bold text-[var(--text)]">
            Catatan revisi untuk {current.employeeName ?? "tim"}
          </label>
          <textarea
            id={`revise-${task.id}`}
            {...FIELDS.reviseStep.note}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Contoh: Hook-nya kurang nendang, coba angkat masalah UMKM yang belum punya website…"
            className="w-full resize-none rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
          />
          <button type="submit" disabled={revise.isPending} className={`${btn} bg-amber-500 text-white`}>
            {revise.isPending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Kirim Revisi
          </button>
        </form>
      ) : null}

      {showPackage && pkgText ? (
        <pre className="nice-scroll mt-2 max-h-72 overflow-y-auto rounded-xl bg-[#17252b] p-3 text-xs whitespace-pre-wrap text-emerald-50">
          {pkgText}
        </pre>
      ) : null}
    </article>
  );
}

function TasksPanel({ data, onBuatRencana }: { data: State; onBuatRencana: () => void }) {
  if (data.tasks.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <ClipboardList size={36} className="text-[var(--dim)]" />
        <p className="text-sm text-[var(--dim)]">
          Belum ada tugas. Buat brief pertamamu — nanti dia berhenti dulu di
          kartu RENCANA sampai kamu ketuk Gas Kerjakan, lalu tim jalan
          otomatis antar karyawan dan berhenti di review final aja.
        </p>
        <button
          type="button"
          onClick={onBuatRencana}
          className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 font-display text-sm font-extrabold text-white"
        >
          <Plus size={16} /> Buat Rencana
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {data.tasks.map((t) => (
        <TaskCard key={t.id} task={t} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Team panel + employee form
// ---------------------------------------------------------------------------

type EmpFormState = {
  name: string;
  presetKey: string;
  role: string;
  focus: string;
  traits: string;
  catchphrase: string;
  skills: string;
  muslim: boolean;
  zone: string;
  color: string;
};

const EMPTY_FORM: EmpFormState = {
  name: "",
  presetKey: "custom",
  role: "",
  focus: "",
  traits: "",
  catchphrase: "",
  skills: "",
  muslim: true,
  zone: "kantor",
  color: "#f26b1d",
};

function EmployeeForm({
  data,
  initial,
  editingId,
  onDone,
}: {
  data: State;
  initial: EmpFormState;
  editingId: number | null;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<EmpFormState>(initial);
  const [error, setError] = useState("");
  const set = (k: keyof EmpFormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name.trim(),
        role: form.role.trim(),
        focus: form.focus.trim(),
        traits: form.traits.trim(),
        catchphrase: form.catchphrase.trim(),
        skills: form.skills.trim(),
        muslim: form.muslim,
        zone: form.zone as EmpFormState["zone"] as "kantor",
        color: form.color,
      };
      return editingId
        ? await api.updateEmployee({ id: editingId, ...payload })
        : await api.addEmployee({ presetKey: form.presetKey, ...payload });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["office-state"] });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan karyawan."),
  });

  const applyPreset = (key: string) => {
    const p = data.presets.find((x) => x.key === key);
    if (!p) {
      setForm((f) => ({ ...f, presetKey: "custom" }));
      return;
    }
    setForm((f) => ({
      ...f,
      presetKey: p.key,
      role: p.role,
      focus: p.focus,
      traits: p.traits,
      catchphrase: p.catchphrase,
      skills: p.skills,
      zone: p.zone,
      color: p.color,
    }));
  };

  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm";
  const labelCls = "mb-1 block text-sm font-bold text-[var(--text)]";

  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-white p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.name.trim()) return setError("Nama karyawan wajib diisi.");
        if (!form.role.trim()) return setError("Peran wajib diisi — pilih preset atau tulis manual.");
        setError("");
        save.mutate();
      }}
    >
      <p className="font-display text-sm font-extrabold text-[var(--text)]">
        {editingId ? "Ubah Kartu Karyawan" : "Tambah Karyawan"}
      </p>
      {!editingId ? (
        <div>
          <label htmlFor="emp-preset" className={labelCls}>Ambil dari preset peran</label>
          <select
            id="emp-preset"
            value={form.presetKey}
            onChange={(e) => applyPreset(e.target.value)}
            className={inputCls}
          >
            <option value="custom">— Tulis manual —</option>
            {data.presets.map((p) => (
              <option key={p.key} value={p.key}>{p.role}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-[var(--dim)]">
            Preset mengisi fokus, sifat, kata khas, dan keahlian otomatis. Karyawan
            baru otomatis dapat tempat tidur di Mess dan area kerja sesuai zonanya.
          </p>
        </div>
      ) : null}
      <div>
        <label htmlFor="emp-name" className={labelCls}>Nama</label>
        <input id="emp-name" {...FIELDS.addEmployee.name} value={form.name} onChange={set("name")} className={inputCls} placeholder="Nama karyawan" />
      </div>
      <div>
        <label htmlFor="emp-role" className={labelCls}>Peran</label>
        <input id="emp-role" {...FIELDS.addEmployee.role} value={form.role} onChange={set("role")} className={inputCls} placeholder="Peran di tim" />
      </div>
      <div>
        <label htmlFor="emp-focus" className={labelCls}>Fokus kerja</label>
        <textarea id="emp-focus" {...FIELDS.addEmployee.focus} value={form.focus} onChange={set("focus")} rows={2} className={`${inputCls} resize-none`} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="emp-traits" className={labelCls}>Sifat</label>
          <input id="emp-traits" {...FIELDS.addEmployee.traits} value={form.traits} onChange={set("traits")} className={inputCls} />
        </div>
        <div>
          <label htmlFor="emp-color" className={labelCls}>Warna baju</label>
          <input id="emp-color" type="color" value={form.color} onChange={set("color")} className="h-10 w-full rounded-xl border border-[var(--border)] bg-white px-1" aria-label="Warna baju karyawan" />
        </div>
      </div>
      <div>
        <label htmlFor="emp-catch" className={labelCls}>Kata khas</label>
        <input id="emp-catch" {...FIELDS.addEmployee.catchphrase} value={form.catchphrase} onChange={set("catchphrase")} className={inputCls} />
      </div>
      <div>
        <label htmlFor="emp-skills" className={labelCls}>Paket keahlian</label>
        <textarea id="emp-skills" {...FIELDS.addEmployee.skills} value={form.skills} onChange={set("skills")} rows={2} className={`${inputCls} resize-none`} />
      </div>
      <div>
        <label htmlFor="emp-zone" className={labelCls}>Area kerja utama</label>
        <select id="emp-zone" value={form.zone} onChange={set("zone")} className={inputCls}>
          {Object.entries(ZONE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>
      <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-bold text-[var(--text)]">
        <input
          type="checkbox"
          checked={form.muslim}
          onChange={(e) => setForm((f) => ({ ...f, muslim: e.target.checked }))}
          className="h-5 w-5 accent-[#f26b1d]"
        />
        Muslim — ikut jadwal sholat di mushala
      </label>
      {error ? <p className="text-sm font-medium text-rose-700">{error}</p> : null}
      <div className="flex gap-2">
        <button type="submit" disabled={save.isPending} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] font-display text-sm font-extrabold text-white disabled:opacity-50">
          {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
          {editingId ? "Simpan Perubahan" : "Tambah ke Tim"}
        </button>
        <button type="button" onClick={onDone} className="min-h-11 rounded-xl bg-black/5 px-4 text-sm font-bold text-[var(--text)]">
          Batal
        </button>
      </div>
    </form>
  );
}

/** One employee's own brain: memory counts, latest learning notes, owner
 * can add a note to this employee or delete an entry. */
function MemorySection({ emp }: { emp: Employee }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const all = useQuery({
    queryKey: ["employee-memories", emp.id],
    queryFn: () => api.getEmployeeMemories({ employeeId: emp.id, limit: 100 }),
    enabled: open && showAll,
  });
  const entries = showAll && all.data ? all.data.memories : emp.latestMemories;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["office-state"] });
    void queryClient.invalidateQueries({ queryKey: ["employee-memories", emp.id] });
  };
  const add = useMutation({
    mutationFn: async (text: string) =>
      api.addEmployeeMemory({ employeeId: emp.id, text, category: "catatan_owner" }),
    onSuccess: () => {
      setNote("");
      setError("");
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan catatan."),
  });
  const del = useMutation({
    mutationFn: async (id: number) => api.deleteEmployeeMemory({ id }),
    onSuccess: invalidate,
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menghapus memori."),
  });

  return (
    <div className="mt-2.5 rounded-xl bg-black/[0.04] p-2.5">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Otak dan memori ${emp.name}, ${emp.memoryCount} entri`}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-9 w-full items-center gap-1.5 text-left text-sm font-bold text-[var(--text)]"
      >
        <Brain size={16} className="shrink-0 text-[var(--accent-2)]" />
        Otak &amp; Memori
        <span className="rounded-full bg-[#17252b] px-2 py-0.5 text-[11px] font-bold text-white">
          {emp.memoryCount} entri
        </span>
        <ChevronDown size={15} className={`ml-auto shrink-0 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div className="mt-2 flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(emp.memoryCounts).map(([cat, n]) => (
              <span key={cat} className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[var(--dim)] shadow-sm">
                {MEMORY_CATEGORY_LABELS[cat] ?? cat}: {n}
              </span>
            ))}
          </div>
          {entries.length === 0 ? (
            <p className="text-xs text-[var(--dim)]">Belum ada memori. Tambahkan catatan pertama untuk {emp.name} di bawah.</p>
          ) : (
            entries.map((m) => (
              <div key={m.id} className="rounded-lg bg-white p-2.5 shadow-sm">
                <p className="text-[13px] leading-snug text-[var(--text)]">{m.text}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--dim)]">
                  <span className="font-bold text-[var(--accent-2)]">{MEMORY_CATEGORY_LABELS[m.category] ?? m.category}</span>
                  <span>{MEMORY_SOURCE_LABELS[m.source] ?? m.source}</span>
                  <span>
                    {new Date(m.createdAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                  </span>
                  {confirmDelete === m.id ? (
                    <button
                      type="button"
                      aria-label={`Yakin hapus memori ${emp.name} nomor ${m.id}`}
                      onClick={() => { del.mutate(m.id); setConfirmDelete(null); }}
                      className="ml-auto min-h-7 rounded-md bg-rose-600 px-2 font-bold text-white"
                    >
                      Yakin hapus?
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Hapus memori ${emp.name}: ${m.text.slice(0, 40)}`}
                      onClick={() => setConfirmDelete(m.id)}
                      className="ml-auto flex min-h-7 items-center gap-1 rounded-md bg-rose-50 px-2 font-bold text-rose-700"
                    >
                      <Trash2 size={12} /> Hapus
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
          {emp.memoryCount > emp.latestMemories.length && !showAll ? (
            <button
              type="button"
              aria-label={`Lihat semua ${emp.memoryCount} memori ${emp.name}`}
              onClick={() => setShowAll(true)}
              className="min-h-9 rounded-lg bg-black/5 text-sm font-bold text-[var(--text)]"
            >
              Lihat semua {emp.memoryCount} memori
            </button>
          ) : null}
          {showAll && all.isPending ? (
            <p className="flex items-center gap-2 text-xs text-[var(--dim)]">
              <Loader2 size={13} className="animate-spin" /> Memuat semua memori…
            </p>
          ) : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) {
                setError(`Tulis dulu catatannya untuk ${emp.name}.`);
                return;
              }
              add.mutate(note.trim());
            }}
            className="flex flex-col gap-1.5"
          >
            <label className="text-xs font-bold text-[var(--text)]" htmlFor={`memory-note-${emp.id}`}>
              Tambah catatan untuk otak {emp.name}
            </label>
            <textarea
              id={`memory-note-${emp.id}`}
              {...FIELDS.addEmployeeMemory.text}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder={`Mis. ingat ya ${emp.name}, …`}
              className="resize-none rounded-lg border border-[var(--border)] bg-white px-2.5 py-2 text-sm text-[var(--text)]"
            />
            <button
              type="submit"
              disabled={add.isPending}
              aria-label={`Simpan catatan ke memori ${emp.name}`}
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-2)] px-3 text-sm font-bold text-white disabled:opacity-50"
            >
              <Plus size={15} /> Simpan ke Memori {emp.name}
            </button>
            {error ? <p className="text-xs font-medium text-rose-700">{error}</p> : null}
          </form>
        </div>
      ) : null}
    </div>
  );
}

function TeamPanel({
  data,
  clockText,
  onChat,
}: {
  data: State;
  clockText: string;
  onChat: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const del = useMutation({
    mutationFn: async (id: number) => api.deleteEmployee({ id }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["office-state"] }),
  });

  return (
    <div className="flex flex-col gap-3">
      {!formOpen && !editing ? (
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#17252b] font-display text-sm font-extrabold text-white"
        >
          <Plus size={16} /> Tambah Karyawan
        </button>
      ) : null}
      {formOpen ? (
        <EmployeeForm data={data} initial={EMPTY_FORM} editingId={null} onDone={() => setFormOpen(false)} />
      ) : null}
      {editing ? (
        <EmployeeForm
          data={data}
          editingId={editing.id}
          initial={{
            name: editing.name,
            presetKey: editing.presetKey,
            role: editing.role,
            focus: editing.focus,
            traits: editing.traits,
            catchphrase: editing.catchphrase,
            skills: editing.skills,
            muslim: editing.muslim,
            zone: editing.zone,
            color: editing.color,
          }}
          onDone={() => setEditing(null)}
        />
      ) : null}
      {data.employees.map((e) => (
        <article key={e.id} className="rounded-2xl border border-[var(--border)] bg-white p-3.5 shadow-sm">
          <div className="flex items-center gap-3">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl font-display text-lg font-extrabold text-white"
              style={{ backgroundColor: e.color }}
            >
              {e.name.slice(0, 1)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display truncate text-[15px] font-bold text-[var(--text)]">
                {e.name} <span className="font-semibold text-[var(--dim)]">• {e.role}</span>
              </p>
              <p className="truncate text-xs text-[var(--dim)]">
                {ZONE_LABELS[e.zone] ?? e.zone} • Bed Mess {e.bedNumber ?? "-"} • {STATUS_LABELS[e.status] ?? e.status}
              </p>
              <p className="truncate text-xs font-semibold text-[var(--accent-2)]">
                Aktivitas sekarang: {liveActivity(e, clockText)}
              </p>
            </div>
          </div>
          <p className="mt-2 text-sm text-[var(--text)]">{e.focus}</p>
          <p className="mt-1 text-xs text-[var(--dim)]">
            Sifat: {e.traits} • Keahlian: {e.skills}
          </p>
          <p className="mt-1 text-xs text-[var(--dim)] italic">“{e.catchphrase}”</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" onClick={() => onChat(e.id)} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-sm font-bold text-white">
              <MessageCircle size={15} /> Chat
            </button>
            <button type="button" onClick={() => { setEditing(e); setFormOpen(false); }} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-black/5 px-3 text-sm font-bold text-[var(--text)]">
              <Pencil size={15} /> Ubah
            </button>
            {confirmDelete === e.id ? (
              <button
                type="button"
                onClick={() => { del.mutate(e.id); setConfirmDelete(null); }}
                className="flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-sm font-bold text-white"
              >
                <Trash2 size={15} /> Yakin Hapus {e.name}?
              </button>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(e.id)} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-50 px-3 text-sm font-bold text-rose-700">
                <Trash2 size={15} /> Hapus
              </button>
            )}
          </div>
          <MemorySection emp={e} />
        </article>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings panel
// ---------------------------------------------------------------------------

function SettingsPanel({ data }: { data: State }) {
  const queryClient = useQueryClient();
  const s = data.settings;
  const [form, setForm] = useState({
    brand: s.brand ?? "",
    niche: s.niche ?? "",
    audience: s.audience ?? "",
    style: s.style ?? "",
    channel: s.channel ?? "",
  });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async () => api.updateSettings(form),
    onSuccess: () => {
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["office-state"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan pengaturan."),
  });
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm";
  const labelCls = "mb-1 block text-sm font-bold text-[var(--text)]";
  const fields: { key: keyof typeof form; label: string; field: React.InputHTMLAttributes<HTMLInputElement> }[] = [
    { key: "brand", label: "Nama brand / kanal", field: FIELDS.updateSettings.brand },
    { key: "niche", label: "Niche utama", field: FIELDS.updateSettings.niche },
    { key: "audience", label: "Audiens utama", field: FIELDS.updateSettings.audience },
    { key: "style", label: "Gaya bicara brand", field: FIELDS.updateSettings.style },
    { key: "channel", label: "Kanal utama", field: FIELDS.updateSettings.channel },
  ];
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.brand.trim()) return setError("Nama brand wajib diisi.");
        setError("");
        setSaved(false);
        save.mutate();
      }}
    >
      {fields.map((f) => (
        <div key={f.key}>
          <label htmlFor={`set-${f.key}`} className={labelCls}>{f.label}</label>
          <input
            id={`set-${f.key}`}
            {...f.field}
            value={form[f.key]}
            onChange={(e) => setForm((v) => ({ ...v, [f.key]: e.target.value }))}
            className={inputCls}
          />
        </div>
      ))}
      <p className="rounded-xl bg-black/[0.04] p-3 text-xs leading-relaxed text-[var(--dim)]">
        Zona waktu kantor: <strong className="text-[var(--text)]">Asia/Jakarta</strong>.
        Aturan mainnya: setelah Gas Kerjakan, langkah antara lanjut
        otomatis antar karyawan dan rantai berhenti di review final untuk
        persetujuanmu. Tidak ada konten yang diposting atau dijadwalkan
        sebelum kamu menyetujuinya. Output akhir kantor adalah
        produk jadi — file final sepaket judul, keyword, deskripsi, dan file
        .txt paketnya — yang kamu unduh dan posting sendiri.
      </p>
      {error ? <p className="text-sm font-medium text-rose-700">{error}</p> : null}
      {saved ? <p className="text-sm font-semibold text-emerald-700">Pengaturan tersimpan.</p> : null}
      <button type="submit" disabled={save.isPending} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] font-display text-sm font-extrabold text-white disabled:opacity-50">
        {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Simpan Pengaturan
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// WASD pad — highlights exactly the key being pressed (owner's request)
// ---------------------------------------------------------------------------

function WasdPad({
  pressed,
  setKey,
}: {
  pressed: Set<string>;
  setKey: (key: string, down: boolean) => void;
}) {
  const bind = (key: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setKey(key, true);
    },
    onPointerUp: () => setKey(key, false),
    onPointerCancel: () => setKey(key, false),
    onLostPointerCapture: () => setKey(key, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const keyCls = (key: string) =>
    `flex h-12 w-12 touch-none items-center justify-center rounded-xl font-display text-base font-extrabold shadow transition select-none ${
      pressed.has(key)
        ? "scale-95 bg-[var(--accent)] text-white shadow-[0_0_0_3px_rgba(242,107,29,0.35)]"
        : "bg-white/90 text-[#17252b]"
    }`;
  return (
    <div className="pointer-events-auto flex flex-col items-center gap-1.5" aria-label="Pad kendali WASD">
      <div className="flex gap-1.5">
        <span className="h-12 w-12" />
        <button type="button" aria-label="Maju (tombol W)" className={keyCls("w")} {...bind("w")}>
          <ArrowUp size={20} />
        </button>
        <span className="h-12 w-12" />
      </div>
      <div className="flex gap-1.5">
        <button type="button" aria-label="Geser kiri (tombol A)" className={keyCls("a")} {...bind("a")}>
          <ArrowLeft size={20} />
        </button>
        <button type="button" aria-label="Mundur (tombol S)" className={keyCls("s")} {...bind("s")}>
          <ArrowDown size={20} />
        </button>
        <button type="button" aria-label="Geser kanan (tombol D)" className={keyCls("d")} {...bind("d")}>
          <ArrowRight size={20} />
        </button>
      </div>
      <div className="mt-1 flex gap-1.5">
        <button
          type="button"
          aria-label="Putar kamera ke kiri (tombol Q)"
          className={`${keyCls("q")} w-auto gap-1 px-3 text-xs`}
          {...bind("q")}
        >
          <RotateCcw size={14} /> Putar
        </button>
        <button
          type="button"
          aria-label="Lompat (tombol Spasi)"
          className={`${keyCls("space")} w-auto gap-1 px-3 text-xs`}
          {...bind("space")}
        >
          Lompat
        </button>
        <button
          type="button"
          aria-label="Putar kamera ke kanan (tombol E)"
          className={`${keyCls("e")} w-auto gap-1 px-3 text-xs`}
          {...bind("e")}
        >
          Putar <RotateCw size={14} />
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

type Panel = "chat" | "tugas" | "tim" | "rencana" | "pengaturan" | null;

const SPEEDS = [1, 4, 16];

export function App() {
  const state = useQuery({
    queryKey: ["office-state"],
    queryFn: () => api.getState({}),
  });
  const data = state.data;

  const [panel, setPanel] = useState<Panel>(null);
  const [mode, setMode] = useState<CameraMode>("orbit");
  const [driving, setDriving] = useState(false);
  const [driveKind, setDriveKind] = useState<VehicleKind | null>(null);
  const [nearVehicle, setNearVehicle] = useState<VehicleKind | null>(null);

  const onNearVehicle = useCallback((v: VehicleKind | null) => {
    setNearVehicle((prev) => (prev === v ? prev : v));
  }, []);
  const [panDrag, setPanDrag] = useState(false);
  const [focusZone, setFocusZone] = useState<FocusZone>("pulau");
  const [focusNonce, setFocusNonce] = useState(0);
  const [chatEmployeeId, setChatEmployeeId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [clockText, setClockText] = useState("08:20");
  const [speedIdx, setSpeedIdx] = useState(0);
  const [seenMsgId, setSeenMsgId] = useState(0);
  const [sceneError, setSceneError] = useState("");

  const keysRef = useRef<Set<string>>(new Set());
  const [pressed, setPressed] = useState<Set<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);

  // Entering Jelajah: move keyboard focus off any button and onto the
  // scene root so physical WASD/arrow keys reliably reach the window
  // listener inside the artifact frame.
  useEffect(() => {
    if (mode !== "jelajah") return;
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body) el.blur?.();
    rootRef.current?.focus({ preventScroll: true });
  }, [mode]);

  const setKey = useCallback((key: string, down: boolean) => {
    if (down) keysRef.current.add(key);
    else keysRef.current.delete(key);
    setPressed(new Set(keysRef.current));
  }, []);

  // Physical keyboard for Jelajah mode. Listeners sit on BOTH window and
  // document in the CAPTURE phase, so keys reach us even when focus rests
  // on the body/canvas — no "click the scene first" trick needed.
  // Owner's locked scheme: WASD MOVES the character; the arrow keys only
  // ROTATE (left/right) and TILT (up/down) the follow camera — arrows
  // never move the character, and the WASD pad lights up for WASD only.
  // Q/E also rotate; Space jumps. Typing in a form field is never hijacked.
  useEffect(() => {
    if (mode !== "jelajah") return;
    const watched = ["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"];
    const mapKey = (e: KeyboardEvent): string | null => {
      if (e.key === " ") return "space";
      const k = e.key.toLowerCase();
      if (!watched.includes(k)) return null;
      return k;
    };
    const isFormTarget = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      if (!el || typeof el.tagName !== "string") return false;
      return (
        el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        el.isContentEditable === true
      );
    };
    const down = (e: KeyboardEvent) => {
      if (isFormTarget(e.target)) return;
      const k = mapKey(e);
      if (!k) return;
      e.preventDefault();
      if (!e.repeat) setKey(k, true);
      else if (!keysRef.current.has(k)) setKey(k, true);
    };
    const up = (e: KeyboardEvent) => {
      const k = mapKey(e);
      if (!k) return;
      setKey(k, false);
    };
    const blur = () => {
      keysRef.current.clear();
      setPressed(new Set());
    };
    const opts: AddEventListenerOptions = { capture: true };
    window.addEventListener("keydown", down, opts);
    document.addEventListener("keydown", down, opts);
    window.addEventListener("keyup", up, opts);
    document.addEventListener("keyup", up, opts);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down, opts);
      document.removeEventListener("keydown", down, opts);
      window.removeEventListener("keyup", up, opts);
      document.removeEventListener("keyup", up, opts);
      window.removeEventListener("blur", blur);
      keysRef.current.clear();
      setPressed(new Set());
    };
  }, [mode, setKey]);

  // Orbit-mode keyboard panning: arrow keys slide the camera (pan) —
  // the keyboard twin of a right-drag / two-finger pan. Active only in
  // Orbit mode and never while typing in a form field.
  useEffect(() => {
    if (mode !== "orbit") return;
    const PAN: Record<string, { dx: number; dz: number }> = {
      arrowright: { dx: 3, dz: 0 },
      arrowleft: { dx: -3, dz: 0 },
      arrowup: { dx: 0, dz: 3 },
      arrowdown: { dx: 0, dz: -3 },
    };
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)
      ) {
        return;
      }
      const step = PAN[e.key.toLowerCase()];
      if (!step) return;
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("office-pan", { detail: step }));
    };
    window.addEventListener("keydown", down, { capture: true });
    return () => window.removeEventListener("keydown", down, { capture: true });
  }, [mode]);

  useEffect(() => {
    const onErr = (e: ErrorEvent) => {
      if (e.message) setSceneError(e.message);
    };
    window.addEventListener("error", onErr);
    return () => window.removeEventListener("error", onErr);
  }, []);

  const onClock = useCallback((text: string) => {
    setClockText((prev) => (prev === text ? prev : text));
  }, []);

  const focus = (zone: FocusZone) => {
    setMode("orbit");
    setDriving(false);
    setDriveKind(null);
    setFocusZone(zone);
    setFocusNonce((n) => n + 1);
  };

  const cycleSpeed = () => {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    window.dispatchEvent(new CustomEvent("office-clock-speed", { detail: SPEEDS[next] }));
  };

  const activeTasks = data?.tasks.filter((t) => t.status === "berjalan" || t.status === "rencana").length ?? 0;
  const latestMsgId = data?.messages.length ? Math.max(...data.messages.map((m) => m.id)) : 0;
  const unread = data
    ? data.messages.filter((m) => m.id > seenMsgId && m.sender === "employee").length
    : 0;

  useEffect(() => {
    if (panel === "chat") setSeenMsgId(latestMsgId);
  }, [panel, latestMsgId]);

  const openChat = (id: number) => {
    setChatEmployeeId(id);
    setPanel("chat");
  };

  if (state.isPending) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#9fd8e8]">
        <Loader2 size={32} className="animate-spin text-[#0b5563]" />
        <p className="font-display text-base font-bold text-[#0b5563]">Menyiapkan pulau kantormu…</p>
      </div>
    );
  }
  if (state.error || !data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#9fd8e8] p-6 text-center">
        <p className="font-display text-base font-bold text-[#0b5563]">
          Data kantor gagal dimuat.
        </p>
        <p className="text-sm text-[#0b5563]">{state.error instanceof Error ? state.error.message : "Coba lagi."}</p>
        <button
          type="button"
          onClick={() => void state.refetch()}
          className="min-h-11 rounded-xl bg-[#17252b] px-5 font-display text-sm font-extrabold text-white"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  const dockBtn =
    "relative flex min-h-11 shrink-0 touch-manipulation items-center gap-1.5 rounded-full px-2.5 text-[13px] font-bold whitespace-nowrap transition sm:px-3.5 sm:text-sm";
  const dockIdle = "bg-white/85 text-[#17252b]";
  const dockActive = "bg-[#17252b] text-white";

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onPointerDown={() => rootRef.current?.focus({ preventScroll: true })}
      className="relative h-dvh w-full overflow-hidden bg-[#9fd8e8] outline-none"
    >
      <IslandScene
        employees={data.employees}
        messages={data.messages}
        mode={mode}
        driving={driving}
        driveVehicle={driveKind}
        onNearVehicle={onNearVehicle}
        panDrag={panDrag}
        focusZone={focusZone}
        focusNonce={focusNonce}
        selectedId={selectedId}
        keysRef={keysRef}
        onSelectEmployee={(id) => {
          setSelectedId(id);
          openChat(id);
        }}
        onClock={onClock}
      />

      {/* Top-left: brand + island clock */}
      <div className="pointer-events-none absolute top-0 right-0 left-0 z-20 flex items-start justify-between gap-2 p-3 pt-safe">
        <div className="pointer-events-auto min-w-0 shrink rounded-2xl bg-[#17252b]/88 px-3.5 py-2.5 text-white shadow-lg backdrop-blur">
          <p className="font-display flex items-center gap-2 text-base leading-tight font-extrabold whitespace-nowrap">
            <span className="truncate">{data.settings.brand ?? "BungRahman"}</span>
            <span className="hidden shrink-0 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold tracking-wide min-[420px]:inline-block">
              2 PULAU • BARELANG
            </span>
          </p>
          <p className="hidden max-w-[240px] truncate text-[11px] text-white/75 min-[480px]:block">
            {data.settings.niche} • {data.settings.channel}
          </p>
        </div>
        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
          <div className="flex items-center gap-2 rounded-2xl bg-white/90 px-2.5 py-2 shadow-lg sm:px-3">
            <Clock3 size={16} className="shrink-0 text-[var(--accent-2)]" />
            <div className="leading-none">
              <p className="font-display text-sm font-extrabold whitespace-nowrap text-[#17252b] tabular-nums">{clockText}</p>
              <p className="hidden text-[10px] font-semibold whitespace-nowrap text-[#5d6d74] min-[480px]:block">{periodLabel(clockText)} • WIB</p>
            </div>
          </div>
          <button
            type="button"
            onClick={cycleSpeed}
            aria-label={`Kecepatan jam kantor, sekarang ${SPEEDS[speedIdx]} kali. Ketuk untuk mengubah.`}
            className="min-h-11 rounded-2xl bg-white/90 px-3 font-display text-sm font-extrabold text-[#17252b] shadow-lg"
          >
            {SPEEDS[speedIdx]}×
          </button>
          <button
            type="button"
            onClick={() => setPanel("pengaturan")}
            aria-label="Pengaturan kantor"
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/90 text-[#17252b] shadow-lg"
          >
            <SettingsIcon size={18} />
          </button>
        </div>
      </div>

      {/* Mode indicator + control hints — always visible so a tap's effect
          is obvious the moment it lands. */}
      <div className="pointer-events-none absolute top-[4.7rem] left-1/2 z-20 w-max max-w-[94vw] -translate-x-1/2 pt-safe sm:top-[5.2rem]">
        {mode === "jelajah" ? (
          <p className="rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-center font-display text-xs font-extrabold text-white shadow-lg">
            {driving
              ? `MENGEMUDI ${driveKind === "moto" ? "MOTOR" : "MOBIL"} — W/S = gas & rem, A/D = setir. Kamera mengikuti dari belakang. Kendaraan berhenti kalau menabrak objek.`
              : nearVehicle
                ? `Di dekat ${nearVehicle === "moto" ? "motor" : "mobil"} — ketuk tombol Kendarai ${nearVehicle === "moto" ? "Motor" : "Mobil"} di bawah untuk mengemudi • WASD = berjalan • Tombol arah = memutar kamera saja`
                : "JELAJAH AKTIF — WASD = karakter berjalan (maju/mundur/geser) • Tombol arah = memutar & menundukkan kamera saja, tidak menggerakkan karakter • Seret layar / Q / E juga memutar kamera • Spasi = lompat • Dekati mobil/motor di parkiran untuk mengendarai"}
          </p>
        ) : (
          <p className="rounded-full bg-[#17252b]/85 px-3.5 py-1.5 text-center text-xs font-semibold text-white shadow-lg backdrop-blur">
            {panDrag
              ? "MODE GESER — seret untuk menggeser kamera. Matikan Mode Geser untuk memutar lagi."
              : "Seret = putar • Seret tombol kanan / dua jari / tombol arah = geser • Roda / cubit = zoom"}
          </p>
        )}
      </div>

      {sceneError ? (
        <div className="absolute top-24 right-3 left-3 z-20 rounded-xl bg-rose-600/95 px-3 py-2 text-center text-xs font-semibold text-white shadow-lg sm:right-auto sm:max-w-sm">
          Ada gangguan tampilan: {sceneError}
          <button type="button" onClick={() => setSceneError("")} aria-label="Tutup pemberitahuan error" className="ml-2 underline">
            Tutup
          </button>
        </div>
      ) : null}

      {/* WASD pad (Jelajah only) */}
      {mode === "jelajah" ? (
        <div className="absolute right-3 bottom-[calc(env(safe-area-inset-bottom)+13rem)] z-20 sm:bottom-[calc(env(safe-area-inset-bottom)+11rem)]">
          <WasdPad pressed={pressed} setKey={setKey} />
        </div>
      ) : null}

      {/* Bottom dock */}
      <div className="pointer-events-auto absolute right-0 bottom-0 left-0 z-30 flex flex-col items-center gap-1.5 px-2 pb-[calc(env(safe-area-inset-bottom)+3.4rem)] sm:pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
        <div className="flex max-w-full flex-wrap justify-center gap-1.5 p-1">
          <button type="button" onClick={() => focus("pulau")} aria-label="Lihat kedua pulau dan Jembatan Barelang" className={`${dockBtn} ${focusZone === "pulau" && mode === "orbit" ? dockActive : dockIdle}`}>
            <Waves size={16} /> Pulau
          </button>
          <button type="button" onClick={() => focus("barelang")} aria-label="Fokus ke Jembatan Barelang, Masjid Sultan Mahmud Riayat Syah, dan bukit Welcome to Batam" className={`${dockBtn} ${focusZone === "barelang" && mode === "orbit" ? dockActive : dockIdle}`}>
            <Landmark size={16} /> Barelang
          </button>
          <button type="button" onClick={() => focus("kantor")} aria-label="Fokus ke kantor utama" className={`${dockBtn} ${focusZone === "kantor" && mode === "orbit" ? dockActive : dockIdle}`}>
            <Building2 size={16} /> Kantor
          </button>
          <button type="button" onClick={() => focus("mess")} aria-label="Fokus ke Mess karyawan" className={`${dockBtn} ${focusZone === "mess" && mode === "orbit" ? dockActive : dockIdle}`}>
            <BedDouble size={16} /> Mess
          </button>
          <button type="button" onClick={() => focus("parkir")} aria-label="Fokus ke parkir dan pos security" className={`${dockBtn} ${focusZone === "parkir" && mode === "orbit" ? dockActive : dockIdle}`}>
            <Shield size={16} /> Parkir
          </button>
          <button type="button" onClick={() => focus("dermaga")} aria-label="Fokus ke dermaga" className={`${dockBtn} ${focusZone === "dermaga" && mode === "orbit" ? dockActive : dockIdle}`}>
            <Anchor size={16} /> Dermaga
          </button>
        </div>
        <div className="flex max-w-full flex-wrap justify-center gap-1.5 rounded-[26px] bg-[#082730]/35 p-1.5 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setPanel("rencana")}
            aria-label="Buat rencana konten baru"
            className={`${dockBtn} bg-[var(--accent)] font-display font-extrabold text-white shadow-lg`}
          >
            <Plus size={17} /> Rencana Baru
          </button>
          <button type="button" onClick={() => setPanel("tugas")} aria-label={`Buka daftar tugas, ${activeTasks} aktif`} className={`${dockBtn} ${dockIdle}`}>
            <ClipboardList size={16} /> Tugas
            {activeTasks > 0 ? (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[11px] font-extrabold text-white">
                {activeTasks}
              </span>
            ) : null}
          </button>
          <button type="button" onClick={() => setPanel("chat")} aria-label={`Buka chat tim${unread ? `, ${unread} pesan belum dibaca` : ""}`} className={`${dockBtn} ${dockIdle}`}>
            <MessageCircle size={16} /> Chat
            {unread > 0 ? (
              <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-extrabold text-white">
                {unread}
              </span>
            ) : null}
          </button>
          <button type="button" onClick={() => setPanel("tim")} aria-label="Buka daftar tim" className={`${dockBtn} ${dockIdle}`}>
            <Users size={16} /> Tim
          </button>
          {mode === "orbit" ? (
            <>
              <button
                type="button"
                onClick={() => setPanDrag((v) => !v)}
                aria-label={panDrag ? "Matikan mode geser kamera" : "Aktifkan mode geser kamera: seret untuk menggeser"}
                aria-pressed={panDrag}
                className={`${dockBtn} ${panDrag ? "bg-[var(--accent-2)] text-white" : dockIdle}`}
              >
                <Move size={16} /> Mode Geser
              </button>
              <button
                type="button"
                onClick={() => setMode("jelajah")}
                aria-label="Masuk mode jelajah jalan kaki"
                className={`${dockBtn} bg-[#17252b] text-white`}
              >
                <Footprints size={16} /> Mode Jelajah
              </button>
            </>
          ) : (
            <>
              {driving ? (
                <button
                  type="button"
                  onClick={() => {
                    setDriving(false);
                    setDriveKind(null);
                  }}
                  aria-label={`Turun dari ${driveKind === "moto" ? "motor" : "mobil"}, kembali jalan kaki`}
                  aria-pressed={driving}
                  className={`${dockBtn} bg-[var(--accent)] font-display font-extrabold text-white`}
                >
                  {driveKind === "moto" ? <Bike size={16} /> : <Car size={16} />}{" "}
                  {driveKind === "moto" ? "Turun dari Motor" : "Turun dari Mobil"}
                </button>
              ) : nearVehicle ? (
                <button
                  type="button"
                  onClick={() => {
                    setDriveKind(nearVehicle);
                    setDriving(true);
                  }}
                  aria-label={
                    nearVehicle === "moto"
                      ? "Kendarai motor merah di parkiran"
                      : "Kendarai mobil oranye di parkiran"
                  }
                  aria-pressed={driving}
                  className={`${dockBtn} bg-[#17252b] font-display font-extrabold text-white`}
                >
                  {nearVehicle === "moto" ? <Bike size={16} /> : <Car size={16} />}{" "}
                  {nearVehicle === "moto" ? "Kendarai Motor" : "Kendarai Mobil"}
                </button>
              ) : (
                <p className="flex min-h-11 items-center rounded-full bg-white/60 px-3 text-[12px] font-semibold whitespace-nowrap text-[#40545e]">
                  Dekati mobil/motor di parkiran untuk mengendarai
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setMode("orbit");
                  setDriving(false);
                  setDriveKind(null);
                  setFocusNonce((n) => n + 1);
                }}
                aria-label="Kembali ke mode orbit"
                className={`${dockBtn} ${dockIdle}`}
              >
                <Waves size={16} /> Mode Orbit
              </button>
            </>
          )}
        </div>
      </div>

      {/* Panels */}
      {panel === "chat" ? (
        <Sheet title="Chat Tim" icon={<MessageCircle size={19} />} onClose={() => setPanel(null)}>
          <ChatPanel
            data={data}
            employeeId={chatEmployeeId ?? data.employees[0]?.id ?? null}
            setEmployeeId={setChatEmployeeId}
            onBuatRencana={() => setPanel("rencana")}
          />
        </Sheet>
      ) : null}
      {panel === "rencana" ? (
        <Sheet title="Rencana Konten Baru" icon={<ClipboardList size={19} />} onClose={() => setPanel(null)}>
          <PlanForm data={data} onDone={() => setPanel("tugas")} />
        </Sheet>
      ) : null}
      {panel === "tugas" ? (
        <Sheet title="Tugas — Auto sampai Review Final" icon={<ClipboardList size={19} />} onClose={() => setPanel(null)}>
          <TasksPanel data={data} onBuatRencana={() => setPanel("rencana")} />
        </Sheet>
      ) : null}
      {panel === "tim" ? (
        <Sheet title="Tim di Pulau" icon={<Users size={19} />} onClose={() => setPanel(null)}>
          <TeamPanel data={data} clockText={clockText} onChat={openChat} />
        </Sheet>
      ) : null}
      {panel === "pengaturan" ? (
        <Sheet title="Pengaturan Kantor" icon={<SettingsIcon size={19} />} onClose={() => setPanel(null)}>
          <SettingsPanel data={data} />
        </Sheet>
      ) : null}
    </div>
  );
}
