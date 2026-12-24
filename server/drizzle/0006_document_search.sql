CREATE TABLE "syncwrite"."document_search" (
	"document_id" text PRIMARY KEY NOT NULL,
	"source_updated_at" timestamp with time zone NOT NULL,
	"terms" text[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "syncwrite"."document_search" ADD CONSTRAINT "document_search_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "syncwrite"."documents"("id") ON DELETE cascade ON UPDATE no action;