CREATE TABLE employee_memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL,
  category TEXT NOT NULL DEFAULT 'pelajaran',
  text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'seed',
  task_id INTEGER,
  step_id INTEGER,
  dedupe_key TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX employee_memories_dedupe_key_idx ON employee_memories (dedupe_key);
--> statement-breakpoint
CREATE INDEX employee_memories_employee_idx ON employee_memories (employee_id, created_at);
