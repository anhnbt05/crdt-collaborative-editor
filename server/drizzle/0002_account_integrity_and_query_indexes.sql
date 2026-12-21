DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM syncwrite.users GROUP BY lower(btrim(email)) HAVING count(*) > 1)
 THEN RAISE EXCEPTION 'Case-insensitive account conflicts must be resolved before migration'; END IF;
 IF EXISTS (SELECT 1 FROM syncwrite.document_invitations GROUP BY document_id, lower(btrim(email)) HAVING count(*) > 1)
 THEN RAISE EXCEPTION 'Case-insensitive invitation conflicts must be resolved before migration'; END IF;
END $$;
--> statement-breakpoint
UPDATE syncwrite.users SET email=lower(btrim(email)) WHERE email<>lower(btrim(email));
--> statement-breakpoint
UPDATE syncwrite.document_invitations SET email=lower(btrim(email)) WHERE email<>lower(btrim(email));
--> statement-breakpoint
UPDATE syncwrite.notifications SET email=lower(btrim(email)) WHERE email<>lower(btrim(email));
--> statement-breakpoint
-- Existing Google grants are unnecessary for application identity. A subsequent Google login
-- stores fresh access/refresh tokens using Better Auth's configured token encryption.
UPDATE syncwrite.accounts SET access_token=NULL, refresh_token=NULL, id_token=NULL,
 access_token_expires_at=NULL, refresh_token_expires_at=NULL WHERE provider_id='google';
--> statement-breakpoint
DROP INDEX "syncwrite"."document_members_user";--> statement-breakpoint
DROP INDEX "syncwrite"."email_outbox_delivery";--> statement-breakpoint
DROP INDEX "syncwrite"."comments_document_created";--> statement-breakpoint
ALTER TABLE "syncwrite"."comments" ADD COLUMN "author_user_id" text;--> statement-breakpoint
ALTER TABLE "syncwrite"."comments" ADD CONSTRAINT "comments_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "syncwrite"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user" ON "syncwrite"."accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "comments_author" ON "syncwrite"."comments" USING btree ("author_user_id");--> statement-breakpoint
CREATE INDEX "document_members_user_document" ON "syncwrite"."document_members" USING btree ("user_id","document_id");--> statement-breakpoint
CREATE INDEX "documents_owner_recent_live" ON "syncwrite"."documents" USING btree ("owner_id","updated_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "syncwrite"."documents"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "documents_owner_name_live" ON "syncwrite"."documents" USING btree ("owner_id",lower("title"),"id") WHERE "syncwrite"."documents"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "email_outbox_pending" ON "syncwrite"."email_outbox" USING btree ("available_at","created_at","id") WHERE "syncwrite"."email_outbox"."status" in ('pending', 'sending');--> statement-breakpoint
CREATE INDEX "email_outbox_document" ON "syncwrite"."email_outbox" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "email_outbox_created" ON "syncwrite"."email_outbox" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "sessions_expiry" ON "syncwrite"."sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "verifications_identifier" ON "syncwrite"."verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "verifications_expiry" ON "syncwrite"."verifications" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_id_owner" ON "syncwrite"."workspaces" USING btree ("id","owner_id");--> statement-breakpoint
CREATE INDEX "comments_document_created" ON "syncwrite"."comments" USING btree ("document_id","created_at","id");--> statement-breakpoint
ALTER TABLE "syncwrite"."email_outbox" ADD CONSTRAINT "email_outbox_status" CHECK ("syncwrite"."email_outbox"."status" in ('pending', 'sending', 'sent', 'failed', 'cancelled'));--> statement-breakpoint
ALTER TABLE "syncwrite"."email_outbox" ADD CONSTRAINT "email_outbox_attempts" CHECK ("syncwrite"."email_outbox"."attempts" >= 0 and "syncwrite"."email_outbox"."attempts" <= 5);--> statement-breakpoint
ALTER TABLE "syncwrite"."users" ADD CONSTRAINT "users_email_normalized" CHECK ("syncwrite"."users"."email" = lower(btrim("syncwrite"."users"."email")));--> statement-breakpoint
ALTER TABLE "syncwrite"."workspaces" ADD CONSTRAINT "workspaces_theme" CHECK ("syncwrite"."workspaces"."theme" in ('light', 'retro', 'pastel', 'dracula', 'dim', 'sunset'));--> statement-breakpoint
ALTER TABLE "syncwrite"."workspaces" ADD CONSTRAINT "workspaces_background" CHECK ("syncwrite"."workspaces"."background" in ('default', 'linen', 'sage', 'lavender', 'ocean', 'peach'));--> statement-breakpoint
ALTER TABLE "syncwrite"."workspaces" ADD CONSTRAINT "workspaces_revision" CHECK ("syncwrite"."workspaces"."revision" >= 0);--> statement-breakpoint
ALTER TABLE "syncwrite"."documents" ADD CONSTRAINT "documents_workspace_owner_fk" FOREIGN KEY ("workspace_id","owner_id") REFERENCES "syncwrite"."workspaces"("id","owner_id") ON DELETE no action ON UPDATE no action;