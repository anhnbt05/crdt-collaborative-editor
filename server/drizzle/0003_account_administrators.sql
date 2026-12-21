ALTER TABLE "syncwrite"."users" ADD COLUMN "system_role" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "syncwrite"."users" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "syncwrite"."users" ADD CONSTRAINT "users_username_unique" UNIQUE("username");--> statement-breakpoint
ALTER TABLE "syncwrite"."users" ADD CONSTRAINT "users_system_role" CHECK ("syncwrite"."users"."system_role" in ('user', 'admin'));--> statement-breakpoint
ALTER TABLE "syncwrite"."users" ADD CONSTRAINT "users_username" CHECK ("syncwrite"."users"."username" is null or ("syncwrite"."users"."username" = lower("syncwrite"."users"."username") and "syncwrite"."users"."username" ~ '^[a-z0-9_.]{3,30}$'));