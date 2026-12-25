ALTER TABLE "approvals" DROP CONSTRAINT "approvals_kind_known";--> statement-breakpoint
ALTER TABLE "role_access" DROP CONSTRAINT "role_access_powers_known";--> statement-breakpoint
ALTER TABLE "admin_roles" ADD COLUMN "dashboard" text DEFAULT 'viewer' NOT NULL;--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "layout" jsonb;--> statement-breakpoint
ALTER TABLE "role_access" ADD COLUMN "without" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_asked_by_admin_users_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_roles" ADD CONSTRAINT "admin_roles_dashboard_known" CHECK ("dashboard" in ('platform', 'operations', 'finance', 'business', 'support', 'riders', 'marketing', 'analytics', 'viewer'));--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_kind_known" CHECK ("kind" in ('refund', 'credit', 'return_payment', 'match_payment', 'reversal', 'payout_answer', 'config', 'commission', 'promotion', 'staff_role', 'staff_invite', 'staff_delete', 'role_access', 'message', 'deletion', 'data_export', 'disclosure'));--> statement-breakpoint
ALTER TABLE "role_access" ADD CONSTRAINT "role_access_without_known" CHECK ("without" <@ array['create', 'edit', 'delete']::text[]);--> statement-breakpoint
ALTER TABLE "role_access" ADD CONSTRAINT "role_access_powers_known" CHECK ("powers" <@ array['prices', 'payouts', 'refunds', 'ledger', 'cash', 'tills', 'suspend', 'dispatch', 'staff', 'admins_create', 'admins_update', 'admins_suspend', 'admins_delete', 'reveal', 'locate', 'approve', 'messages', 'safety', 'privacy', 'jobs', 'exports']::text[]);--> statement-breakpoint
-- Each of KIOSK's own roles opens its own dashboard.
UPDATE "admin_roles" r SET "dashboard" = d.dashboard FROM (VALUES
  ('super_admin', 'platform'), ('operations', 'operations'), ('finance', 'finance'), ('support', 'support'),
  ('verification', 'business'), ('rider_ops', 'riders'), ('marketing', 'marketing'), ('analyst', 'analytics'),
  ('read_only', 'viewer')
) AS d(role, dashboard) WHERE r."key" = d.role;--> statement-breakpoint
-- Downloading reports is now a permission of its own. Roles someone changed, and that could download, still can.
INSERT INTO "role_access" ("id", "role", "sections", "manage", "powers", "by", "reason", "at")
SELECT substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), x."role", x."sections", x."manage", x."powers" || '{exports}'::text[],
  'KIOSK', 'Downloading reports became a permission of its own. This role could already do it.', now()
FROM (SELECT DISTINCT ON ("role") * FROM "role_access" ORDER BY "role", "at" DESC, "id" DESC) x
WHERE 'reports' = ANY(x."sections") AND NOT 'exports' = ANY(x."powers") AND x."role" <> 'read_only';
