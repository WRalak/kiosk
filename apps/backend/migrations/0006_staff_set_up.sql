ALTER TABLE "admin_users" ADD COLUMN "set_up_until" timestamp (3) with time zone;--> statement-breakpoint
-- Whoever never signed in may be given a new first password. No key is shown until they have it.
UPDATE "admin_users" SET "set_up_until" = "created_at" WHERE "last_totp_step" = 0;
