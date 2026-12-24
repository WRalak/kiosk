CREATE TABLE "approvals" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"amount" bigint,
	"input" jsonb NOT NULL,
	"subject_kind" text,
	"subject_id" text,
	"reason" text NOT NULL,
	"asked_by" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp (3) with time zone,
	"note" text,
	"done_at" timestamp (3) with time zone,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "approvals_two_people" CHECK (status <> 'approved' or decided_by <> asked_by),
	CONSTRAINT "approvals_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "approvals_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "approvals_kind_known" CHECK ("kind" in ('refund', 'credit', 'return_payment', 'match_payment', 'reversal', 'payout_answer', 'config', 'commission', 'staff_role', 'role_access', 'message', 'deletion', 'data_export')),
	CONSTRAINT "approvals_amount_not_negative" CHECK ("amount" >= 0),
	CONSTRAINT "approvals_subject_kind_known" CHECK ("subject_kind" in ('customer', 'business', 'rider', 'order', 'payment', 'payout', 'refund', 'ledger', 'ticket', 'case', 'product', 'promotion', 'staff', 'role', 'config', 'message', 'privacy', 'country', 'system')),
	CONSTRAINT "approvals_status_known" CHECK ("status" in ('waiting', 'approved', 'refused', 'withdrawn', 'expired', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "role_access" (
	"id" text PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"sections" text[] NOT NULL,
	"powers" text[] NOT NULL,
	"by" text NOT NULL,
	"reason" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "role_access_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "role_access_role_known" CHECK ("role" in ('super_admin', 'operations', 'finance', 'support', 'verification', 'rider_ops', 'analyst')),
	CONSTRAINT "role_access_sections_known" CHECK ("sections" <@ array['overview', 'orders', 'zones', 'businesses', 'approvals', 'riders', 'customers', 'categories', 'products', 'promotions', 'finance', 'payouts', 'transactions', 'refunds', 'disputes', 'support', 'safety', 'compliance', 'audit', 'privacy', 'growth', 'reports', 'messaging', 'health', 'settings']::text[]),
	CONSTRAINT "role_access_powers_known" CHECK ("powers" <@ array['prices', 'payouts', 'refunds', 'ledger', 'cash', 'tills', 'suspend', 'dispatch', 'staff', 'reveal', 'locate', 'approve', 'messages', 'safety', 'privacy', 'jobs']::text[])
);
--> statement-breakpoint
CREATE TABLE "broadcast_copies" (
	"id" text PRIMARY KEY NOT NULL,
	"broadcast_id" text NOT NULL,
	"account_id" text NOT NULL,
	"promotion" boolean NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "broadcast_copies_broadcastId_accountId_unique" UNIQUE("broadcast_id","account_id"),
	CONSTRAINT "broadcast_copies_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "broadcast_copies_status_known" CHECK ("status" in ('sending', 'push', 'sms', 'nowhere', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "broadcasts" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"kind" text NOT NULL,
	"audience" jsonb NOT NULL,
	"texts" jsonb NOT NULL,
	"sms" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"agreed" integer,
	"scheduled_for" timestamp (3) with time zone,
	"started_at" timestamp (3) with time zone,
	"finished_at" timestamp (3) with time zone,
	"by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "broadcasts_counted" CHECK (status in ('draft', 'cancelled') or agreed is not null),
	CONSTRAINT "broadcasts_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "broadcasts_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "broadcasts_kind_known" CHECK ("kind" in ('promotion', 'announcement', 'service', 'outage')),
	CONSTRAINT "broadcasts_status_known" CHECK ("status" in ('draft', 'waiting', 'scheduled', 'sending', 'sent', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "case_events" (
	"id" text PRIMARY KEY NOT NULL,
	"case_id" text NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"link_kind" text,
	"link_id" text,
	"by" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "case_events_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "case_events_kind_known" CHECK ("kind" in ('opened', 'note', 'evidence', 'assigned', 'status', 'restriction', 'decision', 'reopened')),
	CONSTRAINT "case_events_link_kind_known" CHECK ("link_kind" in ('customer', 'business', 'rider', 'order', 'payment', 'payout', 'refund', 'ledger', 'ticket', 'case', 'product', 'promotion', 'staff', 'role', 'config', 'message', 'privacy', 'country', 'system'))
);
--> statement-breakpoint
CREATE TABLE "cases" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"number" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"subject_kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"order_id" text,
	"ticket_id" text,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"owner_id" text,
	"opened_by" text NOT NULL,
	"outcome" text,
	"decision" text,
	"closed_by" text,
	"closed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "cases_number_unique" UNIQUE("number"),
	CONSTRAINT "cases_closed" CHECK ((status = 'closed') = (outcome is not null)),
	CONSTRAINT "cases_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "cases_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "cases_kind_known" CHECK ("kind" in ('customer_report', 'business_complaint', 'rider_complaint', 'fraud', 'suspicious_payment', 'disputed_order', 'abuse', 'fake_business', 'unsafe_product', 'incident', 'misuse')),
	CONSTRAINT "cases_subject_kind_known" CHECK ("subject_kind" in ('customer', 'business', 'rider', 'order', 'payment', 'payout', 'refund', 'ledger', 'ticket', 'case', 'product', 'promotion', 'staff', 'role', 'config', 'message', 'privacy', 'country', 'system')),
	CONSTRAINT "cases_priority_known" CHECK ("priority" in ('urgent', 'high', 'normal', 'low')),
	CONSTRAINT "cases_status_known" CHECK ("status" in ('open', 'investigating', 'escalated', 'closed')),
	CONSTRAINT "cases_outcome_known" CHECK ("outcome" in ('no_action', 'warned', 'restricted', 'suspended', 'closed_for_good', 'refunded', 'referred'))
);
--> statement-breakpoint
CREATE TABLE "config_drafts" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"effective_from" timestamp (3) with time zone,
	"reason" text DEFAULT '' NOT NULL,
	"by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "config_drafts_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "config_drafts_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"kind" text NOT NULL,
	"given" boolean NOT NULL,
	"source" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "consents_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "consents_kind_known" CHECK ("kind" in ('marketing'))
);
--> statement-breakpoint
CREATE TABLE "message_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"texts" jsonb NOT NULL,
	"by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "message_templates_name_unique" UNIQUE("name"),
	CONSTRAINT "message_templates_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "message_templates_kind_known" CHECK ("kind" in ('promotion', 'announcement', 'service', 'outage'))
);
--> statement-breakpoint
CREATE TABLE "privacy_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"kind" text NOT NULL,
	"account_id" text NOT NULL,
	"received" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"opened_by" text NOT NULL,
	"note" text,
	"approval_id" text,
	"due_at" timestamp (3) with time zone NOT NULL,
	"ready_until" timestamp (3) with time zone,
	"done_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "privacy_requests_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "privacy_requests_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "privacy_requests_kind_known" CHECK ("kind" in ('deletion', 'export')),
	CONSTRAINT "privacy_requests_status_known" CHECK ("status" in ('open', 'ready', 'done', 'refused'))
);
--> statement-breakpoint
CREATE TABLE "ticket_events" (
	"id" text PRIMARY KEY NOT NULL,
	"ticket_id" text NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"by" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "ticket_events_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "ticket_events_kind_known" CHECK ("kind" in ('reply', 'note', 'assigned', 'priority', 'topic', 'stage', 'dispute', 'resolved', 'reopened'))
);
--> statement-breakpoint
CREATE TABLE "releases" (
	"id" text PRIMARY KEY NOT NULL,
	"started_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rider_shifts" (
	"id" text PRIMARY KEY NOT NULL,
	"rider_id" text NOT NULL,
	"status" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "rider_shifts_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "rider_shifts_status_known" CHECK ("status" in ('offline', 'online', 'on_delivery'))
);
--> statement-breakpoint
ALTER TABLE "admin_users" DROP CONSTRAINT "admin_users_role_known";--> statement-breakpoint
ALTER TABLE "config_versions" DROP CONSTRAINT "config_versions_key_known";--> statement-breakpoint
ALTER TABLE "incidents" DROP CONSTRAINT "incidents_section_known";--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "made_by" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "subject_kind" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "subject_id" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "before" jsonb;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "after" jsonb;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "approval_id" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "limits" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "limits_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "limits_reason" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "featured_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "stage" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "priority" text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "topic" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "first_reply_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "resolved_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "reopened" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_asked_by_admin_users_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_decided_by_admin_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "broadcast_copies" ADD CONSTRAINT "broadcast_copies_broadcast_id_broadcasts_id_fk" FOREIGN KEY ("broadcast_id") REFERENCES "public"."broadcasts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "broadcast_copies" ADD CONSTRAINT "broadcast_copies_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_events" ADD CONSTRAINT "case_events_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_owner_id_admin_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_shifts" ADD CONSTRAINT "rider_shifts_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approvals_status_created_at_index" ON "approvals" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "approvals_asked_by_index" ON "approvals" USING btree ("asked_by");--> statement-breakpoint
CREATE INDEX "role_access_role_at_index" ON "role_access" USING btree ("role","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "broadcast_copies_account_id_created_at_index" ON "broadcast_copies" USING btree ("account_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "broadcasts_status_scheduled_for_index" ON "broadcasts" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE INDEX "broadcasts_created_at_index" ON "broadcasts" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "case_events_case_id_at_index" ON "case_events" USING btree ("case_id","at");--> statement-breakpoint
CREATE INDEX "cases_status_created_at_index" ON "cases" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "cases_subject_kind_subject_id_index" ON "cases" USING btree ("subject_kind","subject_id");--> statement-breakpoint
CREATE INDEX "cases_order_id_index" ON "cases" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "config_drafts_key_index" ON "config_drafts" USING btree ("key");--> statement-breakpoint
CREATE INDEX "consents_account_id_kind_at_index" ON "consents" USING btree ("account_id","kind","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "privacy_requests_status_due_at_index" ON "privacy_requests" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_account_id_index" ON "privacy_requests" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "ticket_events_ticket_id_at_index" ON "ticket_events" USING btree ("ticket_id","at");--> statement-breakpoint
CREATE INDEX "rider_shifts_rider_id_at_index" ON "rider_shifts" USING btree ("rider_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "rider_shifts_at_index" ON "rider_shifts" USING btree ("at");--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_owner_id_admin_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_subject_kind_subject_id_at_index" ON "audit_logs" USING btree ("subject_kind","subject_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_logs_sensitive" ON "audit_logs" USING btree ("at" DESC NULLS LAST) WHERE "audit_logs"."sensitive";--> statement-breakpoint
CREATE INDEX "tickets_order_id_index" ON "tickets" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "tickets_owner_id_index" ON "tickets" USING btree ("owner_id");--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_role_known" CHECK ("role" in ('super_admin', 'operations', 'finance', 'support', 'verification', 'rider_ops', 'analyst'));--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_subject_kind_known" CHECK ("subject_kind" in ('customer', 'business', 'rider', 'order', 'payment', 'payout', 'refund', 'ledger', 'ticket', 'case', 'product', 'promotion', 'staff', 'role', 'config', 'message', 'privacy', 'country', 'system'));--> statement-breakpoint
ALTER TABLE "config_versions" ADD CONSTRAINT "config_versions_key_known" CHECK ("key" in ('delivery', 'serviceFee', 'riderPay', 'deliveryMargin', 'checkout', 'referral', 'loyalty', 'promotions', 'refunds', 'settlements', 'costs', 'ads', 'subscriptions', 'catalog', 'languages', 'approvals', 'features', 'messaging'));--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_limits_known" CHECK ("limits" <@ array['everything', 'ordering', 'cash', 'promotions']::text[]);--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_section_known" CHECK ("section" in ('overview', 'orders', 'zones', 'businesses', 'approvals', 'riders', 'customers', 'categories', 'products', 'promotions', 'finance', 'payouts', 'transactions', 'refunds', 'disputes', 'support', 'safety', 'compliance', 'audit', 'privacy', 'growth', 'reports', 'messaging', 'health', 'settings'));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_stage_known" CHECK ("stage" in ('open', 'pending', 'escalated'));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_priority_known" CHECK ("priority" in ('urgent', 'high', 'normal', 'low'));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_topic_known" CHECK ("topic" in ('delivery', 'payment', 'refund', 'quality', 'account', 'business_tools', 'rider_pay', 'safety', 'other'));