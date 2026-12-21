ALTER TABLE "syncwrite"."email_outbox" ADD COLUMN "document_id" text;--> statement-breakpoint
ALTER TABLE "syncwrite"."email_outbox" ADD CONSTRAINT "email_outbox_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "syncwrite"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comments_document_created" ON "syncwrite"."comments" USING btree ("document_id","created_at");--> statement-breakpoint
CREATE INDEX "document_members_user" ON "syncwrite"."document_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "documents_owner_updated" ON "syncwrite"."documents" USING btree ("owner_id","updated_at");--> statement-breakpoint
CREATE INDEX "email_outbox_delivery" ON "syncwrite"."email_outbox" USING btree ("status","available_at");--> statement-breakpoint
CREATE INDEX "invitations_recipient" ON "syncwrite"."document_invitations" USING btree ("email","expires_at");--> statement-breakpoint
CREATE INDEX "notifications_recipient_created" ON "syncwrite"."notifications" USING btree ("email","created_at");--> statement-breakpoint
CREATE INDEX "sessions_user" ON "syncwrite"."sessions" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "syncwrite"."document_members" ADD CONSTRAINT "document_members_role" CHECK ("syncwrite"."document_members"."role" in ('editor','commenter','viewer'));--> statement-breakpoint
ALTER TABLE "syncwrite"."documents" ADD CONSTRAINT "documents_link_role" CHECK ("syncwrite"."documents"."link_role" is null or "syncwrite"."documents"."link_role" in ('editor','commenter','viewer'));--> statement-breakpoint
ALTER TABLE "syncwrite"."document_invitations" ADD CONSTRAINT "invitations_role" CHECK ("syncwrite"."document_invitations"."role" in ('editor','commenter','viewer'));