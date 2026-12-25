CREATE TABLE "admin_invitations" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"role" text NOT NULL,
	"countries" text[] NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"invited_by" text NOT NULL,
	"shown_to" text,
	"sent" integer DEFAULT 1 NOT NULL,
	"sent_at" timestamp (3) with time zone NOT NULL,
	"accepted_at" timestamp (3) with time zone,
	"admin_user_id" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "admin_invitations_tokenHash_unique" UNIQUE("token_hash"),
	CONSTRAINT "admin_invitations_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "admin_invitations_countries_known" CHECK ("countries" <@ array['KE', 'UG', 'TZ', 'RW', 'GH', 'NG']::text[]),
	CONSTRAINT "admin_invitations_status_known" CHECK ("status" in ('pending', 'accepted', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "admin_resets" (
	"id" text PRIMARY KEY NOT NULL,
	"admin_user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"used_at" timestamp (3) with time zone,
	"authenticator" boolean DEFAULT false NOT NULL,
	"asked_by" text,
	"shown_to" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "admin_resets_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "admin_roles" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"built_in" boolean DEFAULT false NOT NULL,
	"retired_at" timestamp (3) with time zone,
	"by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "admin_roles_key_unique" UNIQUE("key"),
	CONSTRAINT "admin_roles_key_shape" CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
	CONSTRAINT "admin_roles_ours_stay" CHECK (not (built_in and retired_at is not null)),
	CONSTRAINT "admin_roles_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$')
);
--> statement-breakpoint
CREATE TABLE "admin_sign_ins" (
	"id" text PRIMARY KEY NOT NULL,
	"admin_user_id" text,
	"email" text NOT NULL,
	"ok" boolean NOT NULL,
	"reason" text,
	"ip" text,
	"agent" text,
	"odd" text,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "admin_sign_ins_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$')
);
--> statement-breakpoint
ALTER TABLE "admin_users" DROP CONSTRAINT "admin_users_role_known";--> statement-breakpoint
ALTER TABLE "approvals" DROP CONSTRAINT "approvals_kind_known";--> statement-breakpoint
ALTER TABLE "role_access" DROP CONSTRAINT "role_access_role_known";--> statement-breakpoint
ALTER TABLE "role_access" DROP CONSTRAINT "role_access_sections_known";--> statement-breakpoint
ALTER TABLE "role_access" DROP CONSTRAINT "role_access_powers_known";--> statement-breakpoint
ALTER TABLE "incidents" DROP CONSTRAINT "incidents_section_known";--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN "agent" text;--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN "seen_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN "changed_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN "previous_hash" text;--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN "previous_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "invited_by" text;--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "status_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "status_note" text;--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "last_sign_in_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "actor_id" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "session_id" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "agent" text;--> statement-breakpoint
ALTER TABLE "role_access" ADD COLUMN "manage" text[];--> statement-breakpoint
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_role_admin_roles_key_fk" FOREIGN KEY ("role") REFERENCES "public"."admin_roles"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_invited_by_admin_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_shown_to_admin_users_id_fk" FOREIGN KEY ("shown_to") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_admin_user_id_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_resets" ADD CONSTRAINT "admin_resets_admin_user_id_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_resets" ADD CONSTRAINT "admin_resets_asked_by_admin_users_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_resets" ADD CONSTRAINT "admin_resets_shown_to_admin_users_id_fk" FOREIGN KEY ("shown_to") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_sign_ins" ADD CONSTRAINT "admin_sign_ins_admin_user_id_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "admin_invitations_one_open" ON "admin_invitations" USING btree ("email") WHERE "admin_invitations"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "admin_invitations_created_at_index" ON "admin_invitations" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "admin_resets_admin_user_id_index" ON "admin_resets" USING btree ("admin_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_roles_name" ON "admin_roles" USING btree (lower("name")) WHERE "admin_roles"."retired_at" is null;--> statement-breakpoint
CREATE INDEX "admin_sign_ins_at_index" ON "admin_sign_ins" USING btree ("at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "admin_sign_ins_admin_user_id_at_index" ON "admin_sign_ins" USING btree ("admin_user_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "admin_sign_ins_email_at_index" ON "admin_sign_ins" USING btree ("email","at" DESC NULLS LAST);--> statement-breakpoint
-- KIOSK's own roles, before anything points at them. What each may do is unchanged.
INSERT INTO "admin_roles" ("id", "key", "name", "note", "built_in", "by", "created_at", "updated_at")
SELECT substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), k, n, d, true, 'KIOSK', now(), now()
FROM (VALUES
  ('super_admin', 'Super Admin', 'Everything, including the administration team'),
  ('operations', 'Operations Admin', 'Orders, deliveries, dispatch and riders'),
  ('finance', 'Finance Admin', 'Transactions, commissions, settlements, refunds and payouts'),
  ('support', 'Customer Support Admin', 'Customers, complaints, disputes and tickets'),
  ('verification', 'Business Admin', 'Business registration, verification, branches and approvals'),
  ('rider_ops', 'Rider Operations Admin', 'Riders, their applications, zones and cash'),
  ('marketing', 'Marketing Admin', 'Promotions, campaigns, coupons and announcements'),
  ('analyst', 'Analytics Admin', 'Reports, metrics and business intelligence, in totals only'),
  ('read_only', 'Read-Only Admin', 'Looks at the parts it is given and changes nothing')
) AS ours(k, n, d);--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_role_admin_roles_key_fk" FOREIGN KEY ("role") REFERENCES "public"."admin_roles"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_invited_by_admin_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_access" ADD CONSTRAINT "role_access_role_admin_roles_key_fk" FOREIGN KEY ("role") REFERENCES "public"."admin_roles"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_sessions_previous_hash_index" ON "admin_sessions" USING btree ("previous_hash");--> statement-breakpoint
CREATE INDEX "admin_users_role_index" ON "admin_users" USING btree ("role");--> statement-breakpoint
-- Accounts that were closed stay closed. Who added each person was only kept as who last set up their sign-in.
UPDATE "admin_users" SET "status" = 'deactivated' WHERE NOT "active";--> statement-breakpoint
UPDATE "admin_users" u SET "invited_by" = u."made_by" WHERE EXISTS (SELECT 1 FROM "admin_users" m WHERE m."id" = u."made_by");--> statement-breakpoint
UPDATE "admin_users" u SET "last_sign_in_at" = (SELECT max(a."at") FROM "audit_logs" a WHERE a."actor" = u."email" AND a."outcome" = 'ok' AND a."action" LIKE 'Signed in%');--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_active_is_status" CHECK (active = (status = 'active'));--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_status_known" CHECK ("status" in ('active', 'suspended', 'deactivated', 'deleted'));--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_kind_known" CHECK ("kind" in ('refund', 'credit', 'return_payment', 'match_payment', 'reversal', 'payout_answer', 'config', 'commission', 'staff_role', 'staff_invite', 'staff_delete', 'role_access', 'message', 'deletion', 'data_export', 'disclosure'));--> statement-breakpoint
ALTER TABLE "role_access" ADD CONSTRAINT "role_access_manage_known" CHECK ("manage" <@ array['overview', 'orders', 'zones', 'businesses', 'approvals', 'riders', 'customers', 'categories', 'products', 'promotions', 'finance', 'payouts', 'transactions', 'refunds', 'disputes', 'support', 'safety', 'compliance', 'audit', 'privacy', 'growth', 'reports', 'messaging', 'health', 'settings', 'admins', 'roles']::text[]);--> statement-breakpoint
ALTER TABLE "role_access" ADD CONSTRAINT "role_access_sections_known" CHECK ("sections" <@ array['overview', 'orders', 'zones', 'businesses', 'approvals', 'riders', 'customers', 'categories', 'products', 'promotions', 'finance', 'payouts', 'transactions', 'refunds', 'disputes', 'support', 'safety', 'compliance', 'audit', 'privacy', 'growth', 'reports', 'messaging', 'health', 'settings', 'admins', 'roles']::text[]);--> statement-breakpoint
ALTER TABLE "role_access" ADD CONSTRAINT "role_access_powers_known" CHECK ("powers" <@ array['prices', 'payouts', 'refunds', 'ledger', 'cash', 'tills', 'suspend', 'dispatch', 'staff', 'admins_create', 'admins_update', 'admins_suspend', 'admins_delete', 'reveal', 'locate', 'approve', 'messages', 'safety', 'privacy', 'jobs']::text[]);--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_section_known" CHECK ("section" in ('overview', 'orders', 'zones', 'businesses', 'approvals', 'riders', 'customers', 'categories', 'products', 'promotions', 'finance', 'payouts', 'transactions', 'refunds', 'disputes', 'support', 'safety', 'compliance', 'audit', 'privacy', 'growth', 'reports', 'messaging', 'health', 'settings', 'admins', 'roles'));--> statement-breakpoint
-- Sign-in history can be added to and never changed, like the audit log.
CREATE TRIGGER "admin_sign_ins_final" BEFORE UPDATE OR DELETE ON "admin_sign_ins" FOR EACH ROW EXECUTE FUNCTION history_is_final();
