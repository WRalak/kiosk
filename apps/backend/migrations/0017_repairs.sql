CREATE TABLE "shortages" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"order_id" text NOT NULL,
	"line" integer NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"qty" integer NOT NULL,
	"unit_price" bigint NOT NULL,
	"offer_id" text,
	"offer_name" text,
	"offer_price" bigint,
	"off_left" bigint NOT NULL,
	"off_swapped" bigint,
	"status" text DEFAULT 'asked' NOT NULL,
	"off" bigint DEFAULT 0 NOT NULL,
	"asked_by" text NOT NULL,
	"answered_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "shortages_some" CHECK (qty > 0),
	CONSTRAINT "shortages_offer" CHECK (num_nulls(offer_id, offer_name, offer_price, off_swapped) in (0, 4)),
	CONSTRAINT "shortages_swapped_for" CHECK (status <> 'swapped' or offer_id is not null),
	CONSTRAINT "shortages_never_dearer" CHECK (offer_price <= unit_price),
	CONSTRAINT "shortages_answered" CHECK ((status = 'asked') = (answered_at is null)),
	CONSTRAINT "shortages_off_as_agreed" CHECK (off = case status when 'left_out' then off_left when 'swapped' then off_swapped else 0 end),
	CONSTRAINT "shortages_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "shortages_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "shortages_unit_price_not_negative" CHECK ("unit_price" >= 0),
	CONSTRAINT "shortages_offer_price_not_negative" CHECK ("offer_price" >= 0),
	CONSTRAINT "shortages_off_left_not_negative" CHECK ("off_left" >= 0),
	CONSTRAINT "shortages_off_swapped_not_negative" CHECK ("off_swapped" >= 0),
	CONSTRAINT "shortages_status_known" CHECK ("status" in ('asked', 'left_out', 'swapped', 'cancelled', 'withdrawn')),
	CONSTRAINT "shortages_off_not_negative" CHECK ("off" >= 0)
);
--> statement-breakpoint
ALTER TABLE "refunds" DROP CONSTRAINT "refunds_kind_known";--> statement-breakpoint
ALTER TABLE "risk_events" DROP CONSTRAINT "risk_events_kind_known";--> statement-breakpoint
ALTER TABLE "order_events" DROP CONSTRAINT "order_events_kind_known";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rider_rating" integer;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "rating_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_events" ADD COLUMN "seq" bigserial NOT NULL;--> statement-breakpoint
ALTER TABLE "shortages" ADD CONSTRAINT "shortages_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shortages" ADD CONSTRAINT "shortages_asked_by_accounts_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shortages_one_a_line" ON "shortages" USING btree ("order_id","line") WHERE "shortages"."status" <> 'withdrawn';--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_rider_rating_range" CHECK (rider_rating between 1 and 5);--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_kind_known" CHECK ("kind" in ('complaint', 'cancelled', 'overpayment', 'left_out'));--> statement-breakpoint
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_kind_known" CHECK ("kind" in ('many_people', 'too_many', 'large_first', 'failed_before', 'not_expected', 'wrong_address', 'cant_receive', 'late_change', 'gps_fake', 'gps_jump', 'far_pickup', 'far_finish'));--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_kind_known" CHECK ("kind" in ('status', 'payment', 'arrived', 'collected', 'pin_right', 'pin_wrong', 'photo', 'handed_over', 'not_delivered', 'item_missing', 'item_answer'));--> statement-breakpoint
CREATE FUNCTION guard_shortage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.order_id, NEW.line, NEW.product_id, NEW.name, NEW.qty, NEW.unit_price, NEW.offer_id, NEW.offer_name, NEW.offer_price, NEW.off_left, NEW.off_swapped, NEW.asked_by, NEW.country)
    IS DISTINCT FROM (OLD.order_id, OLD.line, OLD.product_id, OLD.name, OLD.qty, OLD.unit_price, OLD.offer_id, OLD.offer_name, OLD.offer_price, OLD.off_left, OLD.off_swapped, OLD.asked_by, OLD.country)
    OR OLD.status <> 'asked' THEN
    RAISE EXCEPTION 'What was missing, and what the customer decided, can''t be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER shortages_guard BEFORE UPDATE ON shortages FOR EACH ROW EXECUTE FUNCTION guard_shortage();--> statement-breakpoint
CREATE TRIGGER shortages_kept BEFORE DELETE ON shortages FOR EACH ROW EXECUTE FUNCTION history_is_final();
