CREATE TABLE "shop_hour_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"by" text NOT NULL,
	"by_kind" text NOT NULL,
	"kind" text NOT NULL,
	"before" text NOT NULL,
	"after" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "shop_hour_changes_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "shop_hour_changes_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "shop_hour_changes_by_kind_known" CHECK ("by_kind" in ('business', 'staff')),
	CONSTRAINT "shop_hour_changes_kind_known" CHECK ("kind" in ('week', 'special_days', 'scheduling', 'paused', 'reopened', 'timezone'))
);
--> statement-breakpoint
ALTER TABLE "config_versions" DROP CONSTRAINT "config_versions_key_known";--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "week" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "special_days" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "pause_kind" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "pause_since" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "pause_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "pause_note" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "open_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "takes_scheduled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_hour_changes" ADD CONSTRAINT "shop_hour_changes_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_hour_changes_business_id_at_index" ON "shop_hour_changes" USING btree ("business_id","at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "config_versions" ADD CONSTRAINT "config_versions_key_known" CHECK ("key" in ('delivery', 'serviceFee', 'riderPay', 'deliveryMargin', 'checkout', 'referral', 'loyalty', 'promotions', 'refunds', 'settlements', 'costs', 'ads', 'subscriptions', 'catalog', 'restricted', 'languages', 'approvals', 'features', 'messaging', 'recipients', 'opening'));--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_pause" CHECK (pause_kind is not null or (pause_since is null and pause_until is null and pause_note is null));--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_pause_kind_known" CHECK ("pause_kind" in ('paused', 'closed', 'emergency'));--> statement-breakpoint
CREATE TRIGGER shop_hour_changes_final BEFORE UPDATE OR DELETE ON "shop_hour_changes" FOR EACH ROW EXECUTE FUNCTION history_is_final();
