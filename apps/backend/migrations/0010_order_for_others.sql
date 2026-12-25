CREATE TABLE "order_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"order_id" text NOT NULL,
	"by" text NOT NULL,
	"by_kind" text NOT NULL,
	"verified" text NOT NULL,
	"changed" text NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb NOT NULL,
	"reason" text,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "order_changes_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "order_changes_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "order_changes_by_kind_known" CHECK ("by_kind" in ('customer', 'staff')),
	CONSTRAINT "order_changes_verified_known" CHECK ("verified" in ('session', 'code', 'staff'))
);
--> statement-breakpoint
CREATE TABLE "recipient_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"order_id" text NOT NULL,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"sent" boolean NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "recipient_notices_version_from_one" CHECK (version >= 1),
	CONSTRAINT "recipient_notices_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "recipient_notices_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "recipient_notices_kind_known" CHECK ("kind" in ('sent_to_you', 'on_the_way', 'delivered', 'cancelled', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "recipients" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"alt_phone" text,
	"estate" text NOT NULL,
	"city" text,
	"region" text,
	"street" text,
	"landmark" text NOT NULL,
	"building" text DEFAULT '' NOT NULL,
	"house" text,
	"directions" text,
	"location" "point",
	"keep" boolean DEFAULT true NOT NULL,
	"last_used_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "recipients_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "recipients_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "risk_events" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"kind" text NOT NULL,
	"account_id" text NOT NULL,
	"order_id" text,
	"phone_hash" text,
	"detail" text DEFAULT '' NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	"outcome" text,
	"note" text,
	"reviewed_by" text,
	"reviewed_at" timestamp (3) with time zone,
	CONSTRAINT "risk_events_reviewed" CHECK (num_nulls("outcome", "reviewed_by", "reviewed_at") in (0, 3)),
	CONSTRAINT "risk_events_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "risk_events_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "risk_events_kind_known" CHECK ("kind" in ('many_people', 'too_many', 'large_first', 'failed_before', 'not_expected', 'wrong_address', 'cant_receive', 'late_change')),
	CONSTRAINT "risk_events_outcome_known" CHECK ("outcome" in ('innocent', 'watching', 'case_opened'))
);
--> statement-breakpoint
ALTER TABLE "config_versions" DROP CONSTRAINT "config_versions_key_known";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_phone" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_alt_phone" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_gift" boolean;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_message" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_show_sender" boolean;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_phone_hash" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_version" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_link_hash" text;--> statement-breakpoint
ALTER TABLE "order_changes" ADD CONSTRAINT "order_changes_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipient_notices" ADD CONSTRAINT "recipient_notices_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipients" ADD CONSTRAINT "recipients_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_reviewed_by_admin_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_changes_order_id_at_index" ON "order_changes" USING btree ("order_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "recipient_notices_order_id_at_index" ON "recipient_notices" USING btree ("order_id","at");--> statement-breakpoint
CREATE INDEX "recipients_account_id_index" ON "recipients" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "risk_events_country_at_index" ON "risk_events" USING btree ("country","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "risk_events_account_id_at_index" ON "risk_events" USING btree ("account_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "risk_events_order_id_index" ON "risk_events" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "orders_recipient_phone_hash_created_at_index" ON "orders" USING btree ("recipient_phone_hash","created_at" DESC NULLS LAST) WHERE "orders"."recipient_phone_hash" is not null;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_recipientLinkHash_unique" UNIQUE("recipient_link_hash");--> statement-breakpoint
ALTER TABLE "config_versions" ADD CONSTRAINT "config_versions_key_known" CHECK ("key" in ('delivery', 'serviceFee', 'riderPay', 'deliveryMargin', 'checkout', 'referral', 'loyalty', 'promotions', 'refunds', 'settlements', 'costs', 'ads', 'subscriptions', 'catalog', 'restricted', 'languages', 'approvals', 'features', 'messaging', 'recipients'));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_recipient" CHECK (num_nulls("recipient_gift", "recipient_show_sender", "recipient_version") in (0, 3));--> statement-breakpoint
CREATE TRIGGER order_changes_final BEFORE UPDATE OR DELETE ON "order_changes" FOR EACH ROW EXECUTE FUNCTION history_is_final();
