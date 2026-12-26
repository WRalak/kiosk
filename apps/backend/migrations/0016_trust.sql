CREATE TABLE "ticket_files" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"ticket_id" text NOT NULL,
	"file_key" text NOT NULL,
	"content_type" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "ticket_files_fileKey_unique" UNIQUE("file_key"),
	CONSTRAINT "ticket_files_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "ticket_files_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "order_events" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"order_id" text NOT NULL,
	"kind" text NOT NULL,
	"value" text,
	"by_kind" text NOT NULL,
	"by" text,
	"metres" integer,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "order_events_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "order_events_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "order_events_kind_known" CHECK ("kind" in ('status', 'payment', 'arrived', 'collected', 'pin_right', 'pin_wrong', 'photo', 'handed_over', 'not_delivered')),
	CONSTRAINT "order_events_by_kind_known" CHECK ("by_kind" in ('customer', 'business', 'rider', 'staff', 'system'))
);
--> statement-breakpoint
CREATE TABLE "price_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"product_id" text NOT NULL,
	"product" text NOT NULL,
	"what" text NOT NULL,
	"before" bigint,
	"after" bigint,
	"jump" boolean DEFAULT false NOT NULL,
	"by" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "price_changes_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "price_changes_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "price_changes_before_not_negative" CHECK ("before" >= 0),
	CONSTRAINT "price_changes_after_not_negative" CHECK ("after" >= 0)
);
--> statement-breakpoint
CREATE TABLE "risk_assessments" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"subject_kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"score" integer NOT NULL,
	"signs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seen_at" timestamp (3) with time zone NOT NULL,
	"outcome" text,
	"note" text,
	"case_id" text,
	"reviewed_by" text,
	"reviewed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "risk_assessments_score_range" CHECK (score between 0 and 100),
	CONSTRAINT "risk_assessments_reviewed" CHECK ((outcome is null) = (reviewed_by is null) and (outcome is null) = (reviewed_at is null)),
	CONSTRAINT "risk_assessments_why" CHECK (outcome is null or note is not null),
	CONSTRAINT "risk_assessments_not_themselves" CHECK (subject_kind <> 'staff' or reviewed_by is null or reviewed_by <> subject_id),
	CONSTRAINT "risk_assessments_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "risk_assessments_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "risk_assessments_subject_kind_known" CHECK ("subject_kind" in ('customer', 'business', 'rider', 'staff')),
	CONSTRAINT "risk_assessments_outcome_known" CHECK ("outcome" in ('innocent', 'watching', 'case_opened'))
);
--> statement-breakpoint
ALTER TABLE "ticket_events" DROP CONSTRAINT "ticket_events_kind_known";--> statement-breakpoint
ALTER TABLE "uploads" DROP CONSTRAINT "uploads_purpose_known";--> statement-breakpoint
ALTER TABLE "config_versions" DROP CONSTRAINT "config_versions_key_known";--> statement-breakpoint
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_kind_known";--> statement-breakpoint
ALTER TABLE "risk_events" DROP CONSTRAINT "risk_events_kind_known";--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "side_of" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "appeal_about" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "appeal_of" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "made_by" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "decision" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "at_fault" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "decided_by" text;--> statement-breakpoint
ALTER TABLE "ticket_files" ADD CONSTRAINT "ticket_files_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_assessments" ADD CONSTRAINT "risk_assessments_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_assessments" ADD CONSTRAINT "risk_assessments_reviewed_by_admin_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_files_ticket_id_at_index" ON "ticket_files" USING btree ("ticket_id","at");--> statement-breakpoint
CREATE INDEX "order_events_order_id_at_index" ON "order_events" USING btree ("order_id","at");--> statement-breakpoint
CREATE INDEX "price_changes_product_id_at_index" ON "price_changes" USING btree ("product_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "price_changes_business_id_at_index" ON "price_changes" USING btree ("business_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "risk_assessments_one_open" ON "risk_assessments" USING btree ("subject_kind","subject_id") WHERE "risk_assessments"."outcome" is null;--> statement-breakpoint
CREATE INDEX "risk_assessments_score_index" ON "risk_assessments" USING btree ("score" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "risk_assessments_subject_kind_subject_id_created_at_index" ON "risk_assessments" USING btree ("subject_kind","subject_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_side_of_tickets_id_fk" FOREIGN KEY ("side_of") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_appeal_of_tickets_id_fk" FOREIGN KEY ("appeal_of") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_made_by_admin_users_id_fk" FOREIGN KEY ("made_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_decided_by_admin_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tickets_one_dispute" ON "tickets" USING btree ("account_id","order_id","category") WHERE "tickets"."kind" = 'dispute' and "tickets"."status" = 'open' and "tickets"."side_of" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "tickets_one_appeal" ON "tickets" USING btree ("appeal_of");--> statement-breakpoint
CREATE UNIQUE INDEX "tickets_one_appeal_open" ON "tickets" USING btree ("account_id","role","appeal_about") WHERE "tickets"."kind" = 'appeal' and "tickets"."status" = 'open' and "tickets"."appeal_of" is null;--> statement-breakpoint
CREATE INDEX "tickets_side_of_index" ON "tickets" USING btree ("side_of");--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_reference_unique" UNIQUE("reference");--> statement-breakpoint
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_kind_known" CHECK ("kind" in ('reply', 'note', 'assigned', 'priority', 'topic', 'stage', 'dispute', 'resolved', 'reopened', 'message', 'evidence', 'asked'));--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_purpose_known" CHECK ("purpose" in ('document', 'product', 'proof', 'evidence'));--> statement-breakpoint
ALTER TABLE "config_versions" ADD CONSTRAINT "config_versions_key_known" CHECK ("key" in ('delivery', 'serviceFee', 'riderPay', 'deliveryMargin', 'checkout', 'referral', 'loyalty', 'promotions', 'refunds', 'settlements', 'costs', 'ads', 'subscriptions', 'catalog', 'restricted', 'languages', 'approvals', 'features', 'messaging', 'recipients', 'opening', 'risk'));--> statement-breakpoint
-- Disputes that ended before decisions were kept say so, instead of being given one.
UPDATE "tickets" SET "decision" = 'not_recorded' WHERE "kind" = 'dispute' AND "status" = 'resolved';--> statement-breakpoint
UPDATE "tickets" SET "reference" = 'KD-' || upper(substr(md5('dispute ' || "id"), 1, 8)) WHERE "kind" = 'dispute';--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_decided" CHECK (kind not in ('dispute', 'appeal') or status = 'open' or decision is not null);--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_appeal" CHECK ((kind = 'appeal') = (appeal_about is not null));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_appeal_of" CHECK ((appeal_about is not distinct from 'dispute') = (appeal_of is not null));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_second_look" CHECK (kind <> 'appeal' or made_by is null or decided_by is null or made_by <> decided_by);--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_category_known" CHECK ("category" in ('not_received', 'missing_items', 'wrong_items', 'damaged', 'overcharged', 'refund_problem', 'false_claim', 'not_collected', 'returned_goods', 'payout', 'shop_problem', 'customer_absent', 'rider_conduct', 'shop_conduct', 'customer_conduct', 'other'));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_appeal_about_known" CHECK ("appeal_about" in ('dispute', 'limits', 'suspension'));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_decision_known" CHECK ("decision" in ('upheld', 'partly', 'not_upheld', 'withdrawn', 'no_finding', 'not_recorded'));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_at_fault_known" CHECK ("at_fault" in ('customer', 'business', 'rider', 'kiosk', 'nobody'));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_kind_known" CHECK ("kind" in ('support', 'dispute', 'safety', 'appeal'));--> statement-breakpoint
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_kind_known" CHECK ("kind" in ('many_people', 'too_many', 'large_first', 'failed_before', 'not_expected', 'wrong_address', 'cant_receive', 'late_change', 'gps_jump', 'far_pickup', 'far_finish'));;--> statement-breakpoint
CREATE TRIGGER ticket_files_final BEFORE UPDATE OR DELETE ON "ticket_files" FOR EACH ROW EXECUTE FUNCTION history_is_final();--> statement-breakpoint
CREATE TRIGGER order_events_final BEFORE UPDATE OR DELETE ON "order_events" FOR EACH ROW EXECUTE FUNCTION history_is_final();--> statement-breakpoint
CREATE TRIGGER price_changes_final BEFORE UPDATE OR DELETE ON "price_changes" FOR EACH ROW EXECUTE FUNCTION history_is_final();--> statement-breakpoint
-- Orders from before this record was kept get what is already known: their steps and when their money was confirmed.
INSERT INTO order_events (id, country, order_id, kind, value, by_kind, at)
SELECT substr(md5('order step ' || o.id || ' ' || n), 1, 24), o.country, o.id, 'status', h ->> 'status', 'system', (h ->> 'at')::timestamptz
FROM orders o, jsonb_array_elements(o.history) WITH ORDINALITY x(h, n);--> statement-breakpoint
INSERT INTO order_events (id, country, order_id, kind, value, by_kind, at)
SELECT substr(md5('order money ' || p.id), 1, 24), o.country, o.id, 'payment', 'paid', 'system', p.verified_at
FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.status = 'confirmed' AND p.verified_at IS NOT NULL;--> statement-breakpoint
-- Writes down every step and every change of payment, whichever part of the program made it. The program says who is
-- acting (`kiosk.actor`, as "rider:<id>") for the length of a transaction. Without that, nobody is named.
CREATE FUNCTION note_order_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor text := nullif(current_setting('kiosk.actor', true), '');
  who text := coalesce(split_part(actor, ':', 1), 'system');
  their_id text := nullif(split_part(coalesce(actor, ''), ':', 2), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO order_events (id, country, order_id, kind, value, by_kind, by, at)
    SELECT substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), NEW.country, NEW.id, 'status', h ->> 'status', who, their_id, (h ->> 'at')::timestamptz
    FROM jsonb_array_elements(NEW.history) h;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO order_events (id, country, order_id, kind, value, by_kind, by, at)
    VALUES (substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), NEW.country, NEW.id, 'status', NEW.status, who, their_id, clock_timestamp());
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.payment_status <> 'unpaid') OR (TG_OP = 'UPDATE' AND NEW.payment_status IS DISTINCT FROM OLD.payment_status) THEN
    INSERT INTO order_events (id, country, order_id, kind, value, by_kind, by, at)
    VALUES (substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), NEW.country, NEW.id, 'payment', NEW.payment_status, who, their_id, clock_timestamp());
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER orders_noted AFTER INSERT OR UPDATE OF status, payment_status ON orders FOR EACH ROW EXECUTE FUNCTION note_order_change();--> statement-breakpoint
-- What an order cost, and for whom and from whom it was, is fixed when it is placed. An order that is over stays over,
-- and one paid in the app is paid only when a confirmed payment says so.
CREATE FUNCTION guard_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.subtotal, NEW.delivery_fee, NEW.surge, NEW.service_fee, NEW.credit, NEW.discount, NEW.total, NEW.commission_pct, NEW.commission,
      NEW.customer_id, NEW.business_id, NEW.number, NEW.country)
    IS DISTINCT FROM (OLD.subtotal, OLD.delivery_fee, OLD.surge, OLD.service_fee, OLD.credit, OLD.discount, OLD.total, OLD.commission_pct, OLD.commission,
      OLD.customer_id, OLD.business_id, OLD.number, OLD.country) THEN
    RAISE EXCEPTION 'What an order cost can''t be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  -- Measurements are the customer's own, and go with their account.
  IF NEW.items IS DISTINCT FROM OLD.items AND
    (SELECT jsonb_agg(i - 'measurements' ORDER BY n) FROM jsonb_array_elements(NEW.items) WITH ORDINALITY x(i, n))
    IS DISTINCT FROM (SELECT jsonb_agg(i - 'measurements' ORDER BY n) FROM jsonb_array_elements(OLD.items) WITH ORDINALITY x(i, n)) THEN
    RAISE EXCEPTION 'What was ordered can''t be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status IN ('delivered', 'rejected', 'cancelled') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'An order that is over can''t be opened again' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (OLD.payment_status = 'paid' AND NEW.payment_status NOT IN ('paid', 'refunded')) OR (OLD.payment_status = 'refunded' AND NEW.payment_status <> 'refunded') THEN
    RAISE EXCEPTION 'A paid order can''t become unpaid' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.payment_status = 'paid' AND OLD.payment_status NOT IN ('paid', 'refunded') AND NEW.payment_method <> 'cash' AND NEW.total > 0
    AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = NEW.id AND status = 'confirmed') THEN
    RAISE EXCEPTION 'No confirmed payment says this order is paid' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER orders_guard BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION guard_order();--> statement-breakpoint
-- A confirmed payment is final. All that can still be added is its receipt, the order it turned out to be for, and that
-- it was sent back.
CREATE FUNCTION guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'confirmed' AND (
    (NEW.status, NEW.amount, NEW.currency, NEW.provider, NEW.checkout_request_id, NEW.verified_at, NEW.rider_id, NEW.simulated, NEW.country)
      IS DISTINCT FROM (OLD.status, OLD.amount, OLD.currency, OLD.provider, OLD.checkout_request_id, OLD.verified_at, OLD.rider_id, OLD.simulated, OLD.country)
    OR (OLD.mpesa_receipt IS NOT NULL AND NEW.mpesa_receipt IS DISTINCT FROM OLD.mpesa_receipt)
    OR (OLD.order_id IS NOT NULL AND NEW.order_id IS DISTINCT FROM OLD.order_id)
  ) THEN
    RAISE EXCEPTION 'A confirmed payment can''t be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER payments_guard BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment();--> statement-breakpoint
CREATE FUNCTION guard_refund() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.order_id, NEW.kind, NEW.reason, NEW.asked_by, NEW.country) IS DISTINCT FROM (OLD.order_id, OLD.kind, OLD.reason, OLD.asked_by, OLD.country)
    OR (OLD.status <> 'requested' AND (NEW.amount, NEW.business_part, NEW.commission_back, NEW.borne_by, NEW.decided_by)
      IS DISTINCT FROM (OLD.amount, OLD.business_part, OLD.commission_back, OLD.borne_by, OLD.decided_by))
    OR (OLD.status = 'declined' AND NEW.status <> 'declined')
    OR (OLD.status <> 'requested' AND NEW.status = 'requested') THEN
    RAISE EXCEPTION 'A refund that was decided can''t be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status IN ('approved', 'declined') AND OLD.status = 'requested' AND NEW.decided_by IS NOT DISTINCT FROM NEW.asked_by AND NEW.asked_by IS NOT NULL THEN
    RAISE EXCEPTION 'Whoever asks for a refund can''t decide it' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER refunds_guard BEFORE UPDATE ON refunds FOR EACH ROW EXECUTE FUNCTION guard_refund();--> statement-breakpoint
DO $$
DECLARE kept text;
BEGIN
  FOREACH kept IN ARRAY ARRAY['orders', 'payments', 'refunds', 'tickets', 'payouts'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION history_is_final()', kept || '_kept', kept);
  END LOOP;
END $$;
