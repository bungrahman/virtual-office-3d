// Drizzle schema for Virtual Office 3D.
//
// employees: the AI team (preset roles + owner-added), each with a work zone
//   on the island and an auto-assigned Mess bed number.
// tasks: content briefs moving through the RENCANA -> Gas Kerjakan approval
//   chain; task_steps are the production pipeline steps, one approval each.
// messages: office chat log (owner, employees, system) shown in the chat
//   panel and as speech bubbles in the 3D scene.
// settings: single-row key/value for the office identity (brand, niche, ...).

import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  role: text("role").notNull(),
  presetKey: text("preset_key").notNull().default("custom"),
  focus: text("focus").notNull().default(""),
  traits: text("traits").notNull().default(""),
  catchphrase: text("catchphrase").notNull().default(""),
  skills: text("skills").notNull().default(""),
  muslim: integer("muslim", { mode: "boolean" }).notNull().default(true),
  zone: text("zone", {
    enum: ["kantor", "meeting", "pantry", "mess", "parkir", "lapangan"],
  })
    .notNull()
    .default("kantor"),
  bedNumber: integer("bed_number"),
  color: text("color").notNull().default("#f26b1d"),
  status: text("status", {
    enum: ["idle", "working", "break", "resting"],
  })
    .notNull()
    .default("idle"),
  currentTaskId: integer("current_task_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  brief: text("brief").notNull(),
  format: text("format", { enum: ["teks", "gambar", "video", "landing"] })
    .notNull()
    .default("video"),
  goal: text("goal").notNull().default("Reach"),
  videoModel: text("video_model").notNull().default(""),
  cta: text("cta").notNull().default(""),
  status: text("status", {
    enum: ["rencana", "berjalan", "ditahan", "selesai", "dibatalkan"],
  })
    .notNull()
    .default("rencana"),
  currentStep: integer("current_step").notNull().default(0),
  packageJson: text("package_json"),
  // Finished product bundle: the actual deliverable produced after the
  // final owner approval — media file (gambar/video) or ready text, plus
  // judul + keyword + deskripsi/caption siap pakai. The .txt content
  // package (packageJson) stays alongside it.
  productStatus: text("product_status", {
    // "lolos_bersyarat": landing page passed the server-side SEO QC gate
    // but business-data placeholders ([KOTA], [NAMA ...], placeholder
    // domain/og:image, placeholder image slots) are still present — it is
    // NOT publish-ready until the owner supplies the real data. Plain TEXT
    // column, so the new value needs no migration.
    enum: ["belum", "proses", "siap", "gagal", "perlu_revisi", "lolos_bersyarat"],
  })
    .notNull()
    .default("belum"),
  productKind: text("product_kind", {
    enum: ["gambar", "video", "teks", "landing"],
  }),
  productBlobKey: text("product_blob_key"),
  productContentType: text("product_content_type"),
  productTitle: text("product_title"),
  productKeywords: text("product_keywords"),
  productDescription: text("product_description"),
  productError: text("product_error"),
  productAt: integer("product_at", { mode: "timestamp_ms" }),
  // Owner revision note for the finished product (task-card field), passed
  // verbatim into the image production prompt at the highest priority.
  productRevisionNote: text("product_revision_note"),
  // Visual QC gate report for image products: { status, runId, attempts,
  // checkedAt, checklist, items[{label,pass,note}], failed[] }. Status
  // "siap" is only granted when every checklist item passes.
  productQcJson: text("product_qc_json"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const taskSteps = sqliteTable("task_steps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  taskId: integer("task_id").notNull(),
  stepIndex: integer("step_index").notNull(),
  name: text("name").notNull(),
  employeeId: integer("employee_id"),
  status: text("status", {
    enum: ["menunggu", "proses", "menunggu_review", "selesai"],
  })
    .notNull()
    .default("menunggu"),
  output: text("output"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  employeeId: integer("employee_id"),
  sender: text("sender", { enum: ["owner", "employee", "system"] }).notNull(),
  text: text("text").notNull(),
  taskId: integer("task_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Per-employee brain: each employee's own memories and learning notes.
// category: what kind of note; source: how it got there (seed from jobdesc /
// real history, owner note, or distilled from an owner verdict / work log).
// dedupeKey makes verdict distillation idempotent (one memory per
// step+verdict); identical text per employee is also deduped in code.
export const employeeMemories = sqliteTable(
  "employee_memories",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    employeeId: integer("employee_id").notNull(),
    category: text("category", {
      enum: [
        "pelajaran",
        "preferensi_owner",
        "kesalahan_dihindari",
        "pola_disetujui",
        "log_kerja",
        "catatan_owner",
      ],
    })
      .notNull()
      .default("pelajaran"),
    text: text("text").notNull(),
    source: text("source", {
      enum: ["seed", "owner", "approved", "revision", "redo", "worklog"],
    })
      .notNull()
      .default("seed"),
    taskId: integer("task_id"),
    stepId: integer("step_id"),
    dedupeKey: text("dedupe_key"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("employee_memories_dedupe_key_idx").on(t.dedupeKey)],
);

// Client reference documents uploaded by the owner for a task (company
// profile PDF, product/service photos, logo). The original file lives in
// ctx.blobs (blobKey) for preview/download. Because ctx.blobs has no
// byte-read API (put/getUrl/delete/head/list only), the parts employees
// and the production agent must READ are stored here: extractedText for
// PDFs (unpdf) and a size-capped workingDataBase64 image copy (downscaled
// JPEG/PNG) for vision context and embedding into the finished product.
// kind: gambar (uploaded image) | pdf (uploaded PDF) | gambar_pdf (image
// extracted from inside a PDF, sourceAttachmentId points at that PDF).
export const taskAttachments = sqliteTable("task_attachments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  taskId: integer("task_id").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull().default(0),
  blobKey: text("blob_key"),
  kind: text("kind", { enum: ["gambar", "pdf", "gambar_pdf"] })
    .notNull()
    .default("gambar"),
  sourceAttachmentId: integer("source_attachment_id"),
  extractedText: text("extracted_text"),
  workingDataBase64: text("working_data_base64"),
  workingContentType: text("working_content_type"),
  pageCount: integer("page_count"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
