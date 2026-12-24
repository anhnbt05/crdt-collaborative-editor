CREATE TABLE "syncwrite"."workspace_background_images" (
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"workspace_id" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_background_images_storage_key_filename_pk" PRIMARY KEY("storage_key","filename"),
	CONSTRAINT "workspace_background_images_size" CHECK (octet_length("syncwrite"."workspace_background_images"."bytes") between 1 and 5242880),
	CONSTRAINT "workspace_background_images_type" CHECK ("syncwrite"."workspace_background_images"."content_type" in ('image/png', 'image/jpeg', 'image/gif', 'image/webp'))
);
--> statement-breakpoint
ALTER TABLE "syncwrite"."workspace_background_images" ADD CONSTRAINT "workspace_background_images_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "syncwrite"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_background_images_workspace" ON "syncwrite"."workspace_background_images" USING btree ("workspace_id");