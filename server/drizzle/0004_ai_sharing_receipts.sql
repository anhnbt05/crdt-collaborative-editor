CREATE TABLE "syncwrite"."ai_sharing_receipts" (
	"actor_id" text NOT NULL,
	"action_id" text NOT NULL,
	"document_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ai_sharing_receipts_actor_id_action_id_pk" PRIMARY KEY("actor_id","action_id")
);
--> statement-breakpoint
ALTER TABLE "syncwrite"."ai_sharing_receipts" ADD CONSTRAINT "ai_sharing_receipts_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "syncwrite"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syncwrite"."ai_sharing_receipts" ADD CONSTRAINT "ai_sharing_receipts_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "syncwrite"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_sharing_receipts_expiry" ON "syncwrite"."ai_sharing_receipts" USING btree ("expires_at");