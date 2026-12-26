CREATE TABLE "saved_products" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"product_id" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "saved_products_accountId_productId_unique" UNIQUE("account_id","product_id"),
	CONSTRAINT "saved_products_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "saved_products_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
ALTER TABLE "saved_products" ADD CONSTRAINT "saved_products_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_products" ADD CONSTRAINT "saved_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_products_product_id_index" ON "saved_products" USING btree ("product_id");