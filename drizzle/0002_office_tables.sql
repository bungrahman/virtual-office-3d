DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  preset_key TEXT NOT NULL DEFAULT 'custom',
  focus TEXT NOT NULL DEFAULT '',
  traits TEXT NOT NULL DEFAULT '',
  catchphrase TEXT NOT NULL DEFAULT '',
  skills TEXT NOT NULL DEFAULT '',
  zone TEXT NOT NULL DEFAULT 'kantor',
  bed_number INTEGER,
  color TEXT NOT NULL DEFAULT '#f26b1d',
  status TEXT NOT NULL DEFAULT 'idle',
  current_task_id INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  brief TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'video',
  goal TEXT NOT NULL DEFAULT 'Reach',
  video_model TEXT NOT NULL DEFAULT '',
  cta TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'rencana',
  current_step INTEGER NOT NULL DEFAULT 0,
  package_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE task_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  step_index INTEGER NOT NULL,
  name TEXT NOT NULL,
  employee_id INTEGER,
  status TEXT NOT NULL DEFAULT 'menunggu',
  output TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER,
  sender TEXT NOT NULL,
  text TEXT NOT NULL,
  task_id INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
