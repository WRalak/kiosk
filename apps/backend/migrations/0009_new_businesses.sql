CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"icon" text NOT NULL,
	"parent_key" text,
	"restricted" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "categories_key_unique" UNIQUE("key"),
	CONSTRAINT "categories_key_shape" CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
	CONSTRAINT "categories_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "categories_icon_known" CHECK ("icon" in ('groceries', 'kiosks', 'supermarkets', 'convenience', 'restaurants', 'pharmacy', 'gas', 'bakery', 'butchery', 'mama_mboga', 'fish', 'drinks', 'electronics', 'fashion', 'beauty', 'hardware', 'pets', 'household', 'farm', 'wine', 'beer', 'dress', 'fabric', 'bag', 'other'))
);
--> statement-breakpoint
-- The kinds of shop there were, and the new ones. From here on staff change them in the console.
INSERT INTO "categories" ("id", "key", "label", "icon", "parent_key", "restricted", "sort", "created_at", "updated_at")
SELECT substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), c."key", c."label", c."icon", c."parent", c."restricted", c."sort", now(), now()
FROM (VALUES
  ('groceries', 'Groceries', 'groceries', NULL, false, 0),
  ('kiosks', 'Kiosks and dukas', 'kiosks', NULL, false, 1),
  ('supermarkets', 'Supermarkets', 'supermarkets', NULL, false, 2),
  ('convenience', 'Convenience stores', 'convenience', NULL, false, 3),
  ('restaurants', 'Restaurants', 'restaurants', NULL, false, 4),
  ('pharmacy', 'Pharmacy', 'pharmacy', NULL, false, 5),
  ('gas', 'Gas', 'gas', NULL, false, 6),
  ('bakery', 'Bakery', 'bakery', NULL, false, 7),
  ('butchery', 'Butchery', 'butchery', NULL, false, 8),
  ('mama_mboga', 'Mama mboga', 'mama_mboga', NULL, false, 9),
  ('fish', 'Fish market', 'fish', NULL, false, 10),
  ('drinks', 'Drinks', 'drinks', NULL, false, 11),
  ('electronics', 'Electronics', 'electronics', NULL, false, 12),
  ('fashion', 'Fashion', 'fashion', NULL, false, 13),
  ('african_fashion', 'African fashion and clothing', 'dress', NULL, false, 14),
  ('wines_spirits', 'Wines, spirits and bars', 'wine', NULL, true, 15),
  ('beauty', 'Beauty', 'beauty', NULL, false, 16),
  ('hardware', 'Hardware', 'hardware', NULL, false, 17),
  ('pets', 'Pets', 'pets', NULL, false, 18),
  ('household', 'Household', 'household', NULL, false, 19),
  ('farm', 'Farm supplies', 'farm', NULL, false, 20),
  ('other', 'Other shops', 'other', NULL, false, 21),
  ('wine_shops', 'Wine shops', 'wine', 'wines_spirits', true, 22),
  ('spirits_liquor', 'Spirits and liquor stores', 'wine', 'wines_spirits', true, 23),
  ('licensed_bars', 'Licensed bars', 'wine', 'wines_spirits', true, 24),
  ('pubs_lounges', 'Pubs and lounges', 'wine', 'wines_spirits', true, 25),
  ('beer_distributors', 'Beer distributors', 'beer', 'wines_spirits', true, 26),
  ('soft_drinks', 'Non-alcoholic drinks shops', 'drinks', 'wines_spirits', false, 27),
  ('ankara_dresses', 'Ankara dresses', 'dress', 'african_fashion', false, 28),
  ('kitenge', 'Kitenge clothing', 'dress', 'african_fashion', false, 29),
  ('african_prints', 'African print fashion', 'dress', 'african_fashion', false, 30),
  ('kente', 'Kente clothing', 'dress', 'african_fashion', false, 31),
  ('dashikis', 'Dashikis', 'dress', 'african_fashion', false, 32),
  ('traditional_wear', 'Traditional African wear', 'dress', 'african_fashion', false, 33),
  ('mens_fashion', 'Men’s fashion', 'dress', 'african_fashion', false, 34),
  ('womens_fashion', 'Women’s fashion', 'dress', 'african_fashion', false, 35),
  ('childrens_clothing', 'Children’s clothing', 'dress', 'african_fashion', false, 36),
  ('custom_outfits', 'Custom African outfits', 'dress', 'african_fashion', false, 37),
  ('fabrics', 'Fabrics and textiles', 'fabric', 'african_fashion', false, 38),
  ('shoes_bags', 'Shoes, bags and accessories', 'bag', 'african_fashion', false, 39)
) AS c("key", "label", "icon", "parent", "restricted", "sort");
--> statement-breakpoint
CREATE TABLE "licences" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"kind" text NOT NULL,
	"number" text NOT NULL,
	"issuer" text NOT NULL,
	"file_key" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"sent_by" text NOT NULL,
	"terms" text NOT NULL,
	"note" text,
	"decided_by" text,
	"decided_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "licences_checked" CHECK (status not in ('approved', 'expired', 'withdrawn') or (decided_by is not null and note is not null)),
	CONSTRAINT "licences_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "licences_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "licences_status_known" CHECK ("status" in ('pending', 'approved', 'rejected', 'expired', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "restricted_events" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	"kind" text NOT NULL,
	"business_id" text,
	"order_id" text,
	"licence_id" text,
	"by" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	CONSTRAINT "restricted_events_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "restricted_events_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "restricted_events_kind_known" CHECK ("kind" in ('order_placed', 'order_refused', 'id_checked', 'not_handed_over', 'licence_sent', 'licence_approved', 'licence_rejected', 'licence_expired', 'licence_withdrawn', 'shop_stopped', 'shop_restored'))
);
--> statement-breakpoint
ALTER TABLE "role_access" DROP CONSTRAINT "role_access_powers_known";--> statement-breakpoint
ALTER TABLE "commission_rules" DROP CONSTRAINT "commission_rules_category_known";--> statement-breakpoint
ALTER TABLE "config_versions" DROP CONSTRAINT "config_versions_key_known";--> statement-breakpoint
ALTER TABLE "businesses" DROP CONSTRAINT "businesses_category_known";--> statement-breakpoint
ALTER TABLE "stock_moves" ADD COLUMN "variant" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "subcategories" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "radius_km" double precision;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "areas" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "delivery_hours_from" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "delivery_hours_to" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "returns_policy" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "licence_stop" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "carrier_id" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "id_age" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "id_checked_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "flags_age_cleared" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "fabric" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "measurements" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "make_days" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "final_sale" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_key_categories_key_fk" FOREIGN KEY ("parent_key") REFERENCES "public"."categories"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licences" ADD CONSTRAINT "licences_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licences" ADD CONSTRAINT "licences_sent_by_accounts_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restricted_events" ADD CONSTRAINT "restricted_events_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restricted_events" ADD CONSTRAINT "restricted_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restricted_events" ADD CONSTRAINT "restricted_events_licence_id_licences_id_fk" FOREIGN KEY ("licence_id") REFERENCES "public"."licences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "licences_business_id_status_index" ON "licences" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "licences_country_status_expires_at_index" ON "licences" USING btree ("country","status","expires_at");--> statement-breakpoint
CREATE INDEX "restricted_events_country_at_index" ON "restricted_events" USING btree ("country","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "restricted_events_order_id_index" ON "restricted_events" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "restricted_events_business_id_at_index" ON "restricted_events" USING btree ("business_id","at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_category_categories_key_fk" FOREIGN KEY ("category") REFERENCES "public"."categories"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_category_categories_key_fk" FOREIGN KEY ("category") REFERENCES "public"."categories"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_carrier_id_staff_id_fk" FOREIGN KEY ("carrier_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_access" ADD CONSTRAINT "role_access_powers_known" CHECK ("powers" <@ array['prices', 'payouts', 'refunds', 'ledger', 'cash', 'tills', 'suspend', 'dispatch', 'staff', 'restricted', 'licences', 'admins_create', 'admins_update', 'admins_suspend', 'admins_delete', 'reveal', 'locate', 'approve', 'messages', 'safety', 'privacy', 'jobs', 'exports']::text[]);--> statement-breakpoint
ALTER TABLE "config_versions" ADD CONSTRAINT "config_versions_key_known" CHECK ("key" in ('delivery', 'serviceFee', 'riderPay', 'deliveryMargin', 'checkout', 'referral', 'loyalty', 'promotions', 'refunds', 'settlements', 'costs', 'ads', 'subscriptions', 'catalog', 'restricted', 'languages', 'approvals', 'features', 'messaging'));--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_radius_range" CHECK (radius_km > 0);--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_delivery_hours" CHECK (num_nulls("delivery_hours_from", "delivery_hours_to") in (0, 2));--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_make_days_range" CHECK (make_days between 1 and 120);--> statement-breakpoint
CREATE TRIGGER restricted_events_final BEFORE UPDATE OR DELETE ON "restricted_events" FOR EACH ROW EXECUTE FUNCTION history_is_final();
