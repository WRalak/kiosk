CREATE TABLE "contacts" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"subject_kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"channel" text NOT NULL,
	"outcome" text NOT NULL,
	"note" text NOT NULL,
	"by" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "contacts_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "contacts_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "contacts_subject_kind_known" CHECK ("subject_kind" in ('customer', 'business', 'rider')),
	CONSTRAINT "contacts_channel_known" CHECK ("channel" in ('call', 'sms', 'whatsapp', 'email', 'visit')),
	CONSTRAINT "contacts_outcome_known" CHECK ("outcome" in ('reached', 'no_answer', 'call_back', 'wrong_number', 'not_interested'))
);
--> statement-breakpoint
CREATE TABLE "disclosures" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text,
	"asked_by" text NOT NULL,
	"authority" text NOT NULL,
	"received_on" timestamp (3) with time zone NOT NULL,
	"disclosed" text NOT NULL,
	"told" text NOT NULL,
	"told_note" text NOT NULL,
	"by" text NOT NULL,
	"approval_id" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "disclosures_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "disclosures_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "disclosures_told_known" CHECK ("told" in ('yes', 'not_yet', 'not_allowed'))
);
--> statement-breakpoint
CREATE TABLE "purges" (
	"id" text PRIMARY KEY NOT NULL,
	"accounts" integer NOT NULL,
	"expired" integer NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "purges_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$')
);
--> statement-breakpoint
ALTER TABLE "approvals" DROP CONSTRAINT "approvals_kind_known";--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN "ip" text;--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "pins" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "broadcasts" ADD COLUMN "tested_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disclosures" ADD CONSTRAINT "disclosures_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disclosures" ADD CONSTRAINT "disclosures_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contacts_subject_kind_subject_id_at_index" ON "contacts" USING btree ("subject_kind","subject_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "contacts_account_id_at_index" ON "contacts" USING btree ("account_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "disclosures_at_index" ON "disclosures" USING btree ("at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "disclosures_account_id_index" ON "disclosures" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "purges_at_index" ON "purges" USING btree ("at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_kind_known" CHECK ("kind" in ('refund', 'credit', 'return_payment', 'match_payment', 'reversal', 'payout_answer', 'config', 'commission', 'staff_role', 'role_access', 'message', 'deletion', 'data_export', 'disclosure'));