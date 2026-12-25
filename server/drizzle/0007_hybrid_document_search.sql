-- Catch up installations that applied the hybrid branch before main's keyword migration.
-- Existing document rows, migration history and projections are preserved.
CREATE TABLE IF NOT EXISTS syncwrite.document_search (
  document_id text PRIMARY KEY NOT NULL,
  source_updated_at timestamptz NOT NULL,
  terms text[] NOT NULL,
  CONSTRAINT document_search_document_id_documents_id_fk
    FOREIGN KEY(document_id) REFERENCES syncwrite.documents(id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "syncwrite"."search_documents" (
	"document_id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"revision" text NOT NULL,
	"content_hash" text NOT NULL,
	"model" text NOT NULL,
	"indexed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "syncwrite"."search_jobs" (
	"document_id" text PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_jobs_version" CHECK ("syncwrite"."search_jobs"."version" > 0),
	CONSTRAINT "search_jobs_attempts" CHECK ("syncwrite"."search_jobs"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "syncwrite"."search_passages" (
	"document_id" text NOT NULL,
	"start_offset" integer NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(768),
	"terms" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple'::regconfig, title), 'A') || setweight(to_tsvector('simple'::regconfig, content), 'B')) STORED NOT NULL,
	CONSTRAINT "search_passages_document_id_start_offset_pk" PRIMARY KEY("document_id","start_offset"),
	CONSTRAINT "search_passages_start" CHECK ("syncwrite"."search_passages"."start_offset" >= 0)
);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='search_documents_document_id_documents_id_fk' AND conrelid='syncwrite.search_documents'::regclass) THEN
    ALTER TABLE "syncwrite"."search_documents" ADD CONSTRAINT "search_documents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "syncwrite"."documents"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='search_jobs_document_id_documents_id_fk' AND conrelid='syncwrite.search_jobs'::regclass) THEN
    ALTER TABLE "syncwrite"."search_jobs" ADD CONSTRAINT "search_jobs_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "syncwrite"."documents"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='search_passages_document_id_search_documents_document_id_fk' AND conrelid='syncwrite.search_passages'::regclass) THEN
    ALTER TABLE "syncwrite"."search_passages" ADD CONSTRAINT "search_passages_document_id_search_documents_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "syncwrite"."search_documents"("document_id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "search_jobs_available" ON "syncwrite"."search_jobs" USING btree ("available_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "search_passages_terms" ON "syncwrite"."search_passages" USING gin ("terms");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION syncwrite.clear_deleted_search_projection() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    DELETE FROM syncwrite.search_documents WHERE document_id=NEW.id;
    DELETE FROM syncwrite.search_jobs WHERE document_id=NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='documents_clear_deleted_search_projection'
    AND tgrelid='syncwrite.documents'::regclass) THEN
    CREATE TRIGGER documents_clear_deleted_search_projection
    AFTER UPDATE OF deleted_at ON syncwrite.documents
    FOR EACH ROW EXECUTE FUNCTION syncwrite.clear_deleted_search_projection();
  END IF;
END $$;
