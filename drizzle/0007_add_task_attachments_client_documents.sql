CREATE TABLE task_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  blob_key TEXT,
  kind TEXT NOT NULL DEFAULT 'gambar',
  source_attachment_id INTEGER,
  extracted_text TEXT,
  working_data_base64 TEXT,
  working_content_type TEXT,
  page_count INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX task_attachments_task_id_idx ON task_attachments (task_id);
