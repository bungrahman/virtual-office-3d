ALTER TABLE tasks ADD COLUMN product_status TEXT NOT NULL DEFAULT 'belum';
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN product_kind TEXT;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN product_blob_key TEXT;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN product_content_type TEXT;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN product_title TEXT;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN product_keywords TEXT;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN product_description TEXT;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN product_error TEXT;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN product_at INTEGER;
