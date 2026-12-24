CREATE TABLE "admin_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"admin_user_id" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "admin_sessions_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "admin_users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"countries" text[] DEFAULT '{KE}'::text[] NOT NULL,
	"password_hash" text NOT NULL,
	"totp_secret" text NOT NULL,
	"last_totp_step" integer DEFAULT 0 NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp (3) with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "admin_users_email_unique" UNIQUE("email"),
	CONSTRAINT "admin_users_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "admin_users_role_known" CHECK ("role" in ('super_admin', 'operations', 'finance', 'support', 'verification', 'rider_ops')),
	CONSTRAINT "admin_users_countries_known" CHECK ("countries" <@ array['KE', 'UG', 'TZ', 'RW', 'GH', 'NG']::text[])
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"actor" text NOT NULL,
	"actor_role" text,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"ip" text,
	"outcome" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "audit_logs_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "audit_logs_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "audit_logs_outcome_known" CHECK ("outcome" in ('ok', 'denied', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "addresses" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"label" text NOT NULL,
	"estate" text NOT NULL,
	"city" text,
	"region" text,
	"street" text,
	"landmark" text NOT NULL,
	"building" text DEFAULT '' NOT NULL,
	"house" text,
	"directions" text,
	"phone" text,
	"location" "point",
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "addresses_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "addresses_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "counters" (
	"id" text PRIMARY KEY NOT NULL,
	"value" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "favourites" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"business_id" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "favourites_accountId_businessId_unique" UNIQUE("account_id","business_id"),
	CONSTRAINT "favourites_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "favourites_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "promotion_uses" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"promotion_id" text NOT NULL,
	"phone_hash" text NOT NULL,
	"order_id" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "promotion_uses_promotionId_phoneHash_unique" UNIQUE("promotion_id","phone_hash"),
	CONSTRAINT "promotion_uses_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "promotion_uses_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "promotions" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text,
	"name" text NOT NULL,
	"code" text,
	"type" text NOT NULL,
	"value" double precision DEFAULT 0 NOT NULL,
	"product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"min_spend" bigint DEFAULT 0 NOT NULL,
	"estates" text[] DEFAULT '{}'::text[] NOT NULL,
	"first_order_only" boolean DEFAULT false NOT NULL,
	"starts_at" timestamp (3) with time zone NOT NULL,
	"ends_at" timestamp (3) with time zone NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"budget" bigint,
	"max_discount" bigint,
	"max_uses" integer,
	"per_customer" integer,
	"spent" bigint DEFAULT 0 NOT NULL,
	"redemptions" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "promotions_value_not_negative" CHECK (value >= 0),
	CONSTRAINT "promotions_redemptions_not_negative" CHECK (redemptions >= 0),
	CONSTRAINT "promotions_within_budget" CHECK (spent <= budget),
	CONSTRAINT "promotions_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "promotions_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "promotions_type_known" CHECK ("type" in ('percent', 'fixed', 'bogo', 'deal', 'free_delivery')),
	CONSTRAINT "promotions_min_spend_not_negative" CHECK ("min_spend" >= 0),
	CONSTRAINT "promotions_budget_not_negative" CHECK ("budget" >= 0),
	CONSTRAINT "promotions_max_discount_not_negative" CHECK ("max_discount" >= 0),
	CONSTRAINT "promotions_spent_not_negative" CHECK ("spent" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_moves" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"product_id" text NOT NULL,
	"business_id" text NOT NULL,
	"change" integer NOT NULL,
	"reason" text NOT NULL,
	"balance" integer NOT NULL,
	"by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "stock_moves_balance_not_negative" CHECK (balance >= 0),
	CONSTRAINT "stock_moves_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "stock_moves_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "stock_moves_reason_known" CHECK ("reason" in ('restock', 'adjustment', 'damaged', 'return', 'order', 'counter'))
);
--> statement-breakpoint
CREATE TABLE "zones" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"estate" text NOT NULL,
	"city" text DEFAULT 'Mombasa' NOT NULL,
	"region" text DEFAULT 'Mombasa' NOT NULL,
	"centre" double precision[],
	"polygon" jsonb NOT NULL,
	"delivery_fee" bigint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "zones_country_estate_unique" UNIQUE("country","estate"),
	CONSTRAINT "zones_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "zones_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "zones_delivery_fee_not_negative" CHECK ("delivery_fee" >= 0)
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"pickup" "point" NOT NULL,
	"estate" text NOT NULL,
	"drops" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"distance_km" double precision NOT NULL,
	"earnings" bigint NOT NULL,
	"earning_lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'offered' NOT NULL,
	"rider_id" text,
	"declined_by" text[] DEFAULT '{}'::text[] NOT NULL,
	"accepted_at" timestamp (3) with time zone,
	"arrived_at" timestamp (3) with time zone,
	"picked_up_at" timestamp (3) with time zone,
	"finished_at" timestamp (3) with time zone,
	"review" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "jobs_distance_not_negative" CHECK (distance_km >= 0),
	CONSTRAINT "jobs_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "jobs_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "jobs_earnings_not_negative" CHECK ("earnings" >= 0),
	CONSTRAINT "jobs_status_known" CHECK ("status" in ('offered', 'accepted', 'picked_up', 'completed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "location_pings" (
	"id" text PRIMARY KEY NOT NULL,
	"rider_id" text NOT NULL,
	"job_id" text NOT NULL,
	"location" "point" NOT NULL,
	"simulated" boolean DEFAULT false NOT NULL,
	"at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"account_id" text NOT NULL,
	"purpose" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"attached" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "uploads_key_unique" UNIQUE("key"),
	CONSTRAINT "uploads_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "uploads_purpose_known" CHECK ("purpose" in ('document', 'product', 'proof'))
);
--> statement-breakpoint
CREATE TABLE "ad_events" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "ad_events_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"product_id" text,
	"placement" text NOT NULL,
	"title" text NOT NULL,
	"starts_at" timestamp (3) with time zone NOT NULL,
	"ends_at" timestamp (3) with time zone NOT NULL,
	"budget" bigint NOT NULL,
	"status" text DEFAULT 'review' NOT NULL,
	"note" text,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"settled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "campaigns_budget_positive" CHECK (budget > 0),
	CONSTRAINT "campaigns_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "campaigns_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "campaigns_placement_known" CHECK ("placement" in ('featured_store', 'search', 'featured_product', 'home_banner', 'category')),
	CONSTRAINT "campaigns_budget_not_negative" CHECK ("budget" >= 0),
	CONSTRAINT "campaigns_status_known" CHECK ("status" in ('review', 'approved', 'refused', 'stopped'))
);
--> statement-breakpoint
CREATE TABLE "commission_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"category" text,
	"business_id" text,
	"pct" double precision NOT NULL,
	"kind" text DEFAULT 'standard' NOT NULL,
	"effective_from" timestamp (3) with time zone NOT NULL,
	"effective_to" timestamp (3) with time zone,
	"note" text,
	"by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "commission_rules_pct_range" CHECK (pct between 0 and 100),
	CONSTRAINT "commission_rules_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "commission_rules_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "commission_rules_category_known" CHECK ("category" in ('groceries', 'kiosks', 'supermarkets', 'convenience', 'restaurants', 'pharmacy', 'gas', 'bakery', 'butchery', 'mama_mboga', 'fish', 'drinks', 'electronics', 'fashion', 'beauty', 'hardware', 'pets', 'household', 'farm', 'other')),
	CONSTRAINT "commission_rules_kind_known" CHECK ("kind" in ('standard', 'promotional'))
);
--> statement-breakpoint
CREATE TABLE "config_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"effective_from" timestamp (3) with time zone NOT NULL,
	"note" text,
	"by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "config_versions_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "config_versions_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "config_versions_key_known" CHECK ("key" in ('delivery', 'serviceFee', 'riderPay', 'deliveryMargin', 'checkout', 'referral', 'loyalty', 'promotions', 'refunds', 'settlements', 'costs', 'ads', 'subscriptions', 'catalog', 'languages'))
);
--> statement-breakpoint
CREATE TABLE "credit_moves" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"key" text NOT NULL,
	"account_id" text NOT NULL,
	"change" bigint NOT NULL,
	"kind" text NOT NULL,
	"order_id" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "credit_moves_key_unique" UNIQUE("key"),
	CONSTRAINT "credit_moves_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "credit_moves_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "credit_moves_kind_known" CHECK ("kind" in ('referral', 'loyalty', 'order', 'returned', 'goodwill'))
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"key" text NOT NULL,
	"type" text NOT NULL,
	"debit" text NOT NULL,
	"credit" text NOT NULL,
	"amount" bigint NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	"actor" text NOT NULL,
	"reference" text NOT NULL,
	"order_id" text,
	"business_id" text,
	"rider_id" text,
	"account_id" text,
	"reverses" text,
	"simulated" boolean DEFAULT false NOT NULL,
	"meta" jsonb,
	CONSTRAINT "ledger_entries_key_unique" UNIQUE("key"),
	CONSTRAINT "ledger_entries_reverses_unique" UNIQUE("reverses"),
	CONSTRAINT "ledger_entries_amount_positive" CHECK (amount > 0),
	CONSTRAINT "ledger_entries_two_accounts" CHECK (debit <> credit),
	CONSTRAINT "ledger_entries_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "ledger_entries_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "ledger_entries_type_known" CHECK ("type" in ('customer_payment', 'sale', 'commission', 'delivery_fee', 'service_fee', 'promotion', 'credit_used', 'rider_earning', 'delivery_subsidy', 'refund', 'payout', 'cash_handed_in', 'referral_reward', 'loyalty_reward', 'ad_payment', 'subscription_payment', 'processing_fee', 'operating_expense', 'transfer', 'correction')),
	CONSTRAINT "ledger_entries_debit_known" CHECK ("debit" in ('mpesa', 'airtel', 'mtn', 'paystack', 'bank', 'rider_cash', 'customer_deposits', 'unmatched_receipts', 'business_payable', 'rider_payable', 'payouts_in_transit', 'refunds_payable', 'customer_credit', 'ads_prepaid', 'order_clearing', 'owner_funds', 'commission_revenue', 'delivery_revenue', 'service_fee_revenue', 'ad_revenue', 'subscription_revenue', 'rider_cost', 'promotion_cost', 'delivery_subsidy_cost', 'referral_cost', 'loyalty_cost', 'refund_loss', 'payment_cost', 'operating_expense')),
	CONSTRAINT "ledger_entries_credit_known" CHECK ("credit" in ('mpesa', 'airtel', 'mtn', 'paystack', 'bank', 'rider_cash', 'customer_deposits', 'unmatched_receipts', 'business_payable', 'rider_payable', 'payouts_in_transit', 'refunds_payable', 'customer_credit', 'ads_prepaid', 'order_clearing', 'owner_funds', 'commission_revenue', 'delivery_revenue', 'service_fee_revenue', 'ad_revenue', 'subscription_revenue', 'rider_cost', 'promotion_cost', 'delivery_subsidy_cost', 'referral_cost', 'loyalty_cost', 'refund_loss', 'payment_cost', 'operating_expense')),
	CONSTRAINT "ledger_entries_amount_not_negative" CHECK ("amount" >= 0),
	CONSTRAINT "ledger_entries_currency_known" CHECK ("currency" in ('KES', 'UGX', 'TZS', 'RWF', 'GHS', 'NGN')),
	CONSTRAINT "ledger_entries_status_known" CHECK ("status" in ('posted'))
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"payee_type" text NOT NULL,
	"payee_id" text NOT NULL,
	"refund_id" text,
	"payment_id" text,
	"period_from" timestamp (3) with time zone,
	"period_to" timestamp (3) with time zone NOT NULL,
	"gross" bigint NOT NULL,
	"deductions" bigint DEFAULT 0 NOT NULL,
	"net" bigint NOT NULL,
	"channel" text NOT NULL,
	"provider" text DEFAULT 'mpesa' NOT NULL,
	"currency" text NOT NULL,
	"destination" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"prepared_by" text NOT NULL,
	"approved_by" text,
	"request_id" text,
	"conversation_id" text,
	"mpesa_ref" text,
	"failure" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp (3) with time zone,
	"paid_at" timestamp (3) with time zone,
	"simulated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "payouts_refundId_unique" UNIQUE("refund_id"),
	CONSTRAINT "payouts_paymentId_unique" UNIQUE("payment_id"),
	CONSTRAINT "payouts_mpesaRef_unique" UNIQUE("mpesa_ref"),
	CONSTRAINT "payouts_net_positive" CHECK (net > 0),
	CONSTRAINT "payouts_adds_up" CHECK (net = gross - deductions),
	CONSTRAINT "payouts_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "payouts_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "payouts_payee_type_known" CHECK ("payee_type" in ('business', 'rider', 'customer')),
	CONSTRAINT "payouts_gross_not_negative" CHECK ("gross" >= 0),
	CONSTRAINT "payouts_deductions_not_negative" CHECK ("deductions" >= 0),
	CONSTRAINT "payouts_net_not_negative" CHECK ("net" >= 0),
	CONSTRAINT "payouts_channel_known" CHECK ("channel" in ('b2c', 'till', 'paybill')),
	CONSTRAINT "payouts_provider_known" CHECK ("provider" in ('mpesa', 'airtel', 'mtn', 'paystack', 'bank')),
	CONSTRAINT "payouts_currency_known" CHECK ("currency" in ('KES', 'UGX', 'TZS', 'RWF', 'GHS', 'NGN')),
	CONSTRAINT "payouts_status_known" CHECK ("status" in ('waiting', 'sending', 'unknown', 'failed', 'paid', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "point_lots" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"order_id" text NOT NULL,
	"earned" integer NOT NULL,
	"remaining" integer NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "point_lots_orderId_unique" UNIQUE("order_id"),
	CONSTRAINT "point_lots_earned_positive" CHECK (earned > 0),
	CONSTRAINT "point_lots_remaining_range" CHECK (remaining between 0 and earned),
	CONSTRAINT "point_lots_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "point_lots_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "point_moves" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"change" integer NOT NULL,
	"kind" text NOT NULL,
	"order_id" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "point_moves_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "point_moves_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "point_moves_kind_known" CHECK ("kind" in ('earned', 'redeemed', 'expired', 'refunded'))
);
--> statement-breakpoint
CREATE TABLE "referrals" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"referrer_id" text NOT NULL,
	"friend_id" text NOT NULL,
	"phone_hash" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"reason" text,
	"order_id" text,
	"rewarded_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "referrals_friendId_unique" UNIQUE("friend_id"),
	CONSTRAINT "referrals_phoneHash_unique" UNIQUE("phone_hash"),
	CONSTRAINT "referrals_two_people" CHECK (referrer_id <> friend_id),
	CONSTRAINT "referrals_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "referrals_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "referrals_status_known" CHECK ("status" in ('waiting', 'rewarded', 'held', 'refused'))
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"plan" text DEFAULT 'free' NOT NULL,
	"price" bigint DEFAULT 0 NOT NULL,
	"renews_at" timestamp (3) with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "subscriptions_businessId_unique" UNIQUE("business_id"),
	CONSTRAINT "subscriptions_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "subscriptions_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "subscriptions_plan_known" CHECK ("plan" in ('free', 'growth', 'pro', 'enterprise')),
	CONSTRAINT "subscriptions_price_not_negative" CHECK ("price" >= 0),
	CONSTRAINT "subscriptions_status_known" CHECK ("status" in ('active', 'cancelling'))
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"phone" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"email" text,
	"language" text DEFAULT 'en' NOT NULL,
	"credit" bigint DEFAULT 0 NOT NULL,
	"referral_code" text,
	"active_role" text DEFAULT 'customer' NOT NULL,
	"deletion_requested_at" timestamp (3) with time zone,
	"deletion_purge_after" timestamp (3) with time zone,
	"deletion_purged_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "accounts_phone_unique" UNIQUE("phone"),
	CONSTRAINT "accounts_referralCode_unique" UNIQUE("referral_code"),
	CONSTRAINT "accounts_deletion" CHECK (num_nulls("deletion_requested_at", "deletion_purge_after") in (0, 2)),
	CONSTRAINT "accounts_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "accounts_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "accounts_language_known" CHECK ("language" in ('en', 'sw', 'lg', 'rw', 'fr', 'ha', 'yo', 'ig', 'tw', 'am', 'om')),
	CONSTRAINT "accounts_credit_not_negative" CHECK ("credit" >= 0),
	CONSTRAINT "accounts_active_role_known" CHECK ("active_role" in ('customer', 'business', 'rider'))
);
--> statement-breakpoint
CREATE TABLE "otp_codes" (
	"id" text PRIMARY KEY NOT NULL,
	"phone" text NOT NULL,
	"code_hash" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"last_sent_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "otp_codes_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "rate_limits_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "role_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"role" text NOT NULL,
	"status" text NOT NULL,
	"business_id" text,
	"staff_role" text,
	"rider_id" text,
	"note" text,
	"decided_by" text,
	"decided_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "role_grants_accountId_role_unique" UNIQUE("account_id","role"),
	CONSTRAINT "role_grants_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "role_grants_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "role_grants_role_known" CHECK ("role" in ('customer', 'business', 'rider')),
	CONSTRAINT "role_grants_status_known" CHECK ("status" in ('pending', 'approved', 'rejected')),
	CONSTRAINT "role_grants_staff_role_known" CHECK ("staff_role" in ('owner', 'manager', 'cashier', 'order_manager', 'inventory_manager'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"access_expires_at" timestamp (3) with time zone NOT NULL,
	"refresh_hash" text NOT NULL,
	"parent_hash" text,
	"used" boolean DEFAULT false NOT NULL,
	"spent" text[] DEFAULT '{}'::text[] NOT NULL,
	"account_id" text NOT NULL,
	"active_role" text NOT NULL,
	"app" text,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"device" text,
	"push_token" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "sessions_tokenHash_unique" UNIQUE("token_hash"),
	CONSTRAINT "sessions_refreshHash_unique" UNIQUE("refresh_hash"),
	CONSTRAINT "sessions_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "sessions_active_role_known" CHECK ("active_role" in ('customer', 'business', 'rider')),
	CONSTRAINT "sessions_app_known" CHECK ("app" in ('customer', 'business', 'rider'))
);
--> statement-breakpoint
CREATE TABLE "sign_in_events" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"phone_hash" text NOT NULL,
	"device_hash" text,
	"ip_hash" text NOT NULL,
	"reason" text,
	"at" timestamp (3) with time zone NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "sign_in_events_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "sign_in_events_kind_known" CHECK ("kind" in ('sent', 'verified', 'wrong_code', 'refused'))
);
--> statement-breakpoint
CREATE TABLE "businesses" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"estate" text NOT NULL,
	"landmark" text NOT NULL,
	"location" "point",
	"opens_at" text NOT NULL,
	"closes_at" text NOT NULL,
	"open" boolean DEFAULT false NOT NULL,
	"min_order" bigint DEFAULT 0 NOT NULL,
	"delivery_modes" text[] NOT NULL,
	"till" text NOT NULL,
	"till_kind" text DEFAULT 'till' NOT NULL,
	"phone" text,
	"kra_pin" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"cover" text,
	"rating" double precision,
	"rating_count" integer DEFAULT 0 NOT NULL,
	"review" boolean DEFAULT false NOT NULL,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"parent_id" text,
	"payout_hold" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "businesses_rating_range" CHECK (rating between 0 and 5),
	CONSTRAINT "businesses_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "businesses_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "businesses_category_known" CHECK ("category" in ('groceries', 'kiosks', 'supermarkets', 'convenience', 'restaurants', 'pharmacy', 'gas', 'bakery', 'butchery', 'mama_mboga', 'fish', 'drinks', 'electronics', 'fashion', 'beauty', 'hardware', 'pets', 'household', 'farm', 'other')),
	CONSTRAINT "businesses_min_order_not_negative" CHECK ("min_order" >= 0),
	CONSTRAINT "businesses_delivery_modes_known" CHECK ("delivery_modes" <@ array['kiosk_rider', 'own_staff', 'pickup']::text[]),
	CONSTRAINT "businesses_till_kind_known" CHECK ("till_kind" in ('till', 'paybill')),
	CONSTRAINT "businesses_status_known" CHECK ("status" in ('pending', 'active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "counter_sales" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"by" text NOT NULL,
	"client_key" text NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"total" bigint NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"note" text,
	"voided_at" timestamp (3) with time zone,
	"voided_by" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "counter_sales_businessId_clientKey_unique" UNIQUE("business_id","client_key"),
	CONSTRAINT "counter_sales_businessId_reference_unique" UNIQUE("business_id","reference"),
	CONSTRAINT "counter_sales_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "counter_sales_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "counter_sales_total_not_negative" CHECK ("total" >= 0),
	CONSTRAINT "counter_sales_method_known" CHECK ("method" in ('cash', 'mobile_money', 'credit'))
);
--> statement-breakpoint
CREATE TABLE "group_baskets" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"code" text NOT NULL,
	"host_id" text NOT NULL,
	"business_id" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"people" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "group_baskets_code_unique" UNIQUE("code"),
	CONSTRAINT "group_baskets_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "group_baskets_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "group_baskets_status_known" CHECK ("status" in ('open', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"number" text NOT NULL,
	"customer_id" text NOT NULL,
	"business_id" text NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subtotal" bigint NOT NULL,
	"delivery_fee" bigint NOT NULL,
	"surge" bigint DEFAULT 0 NOT NULL,
	"distance_km" double precision,
	"economics_fee" bigint,
	"economics_rider_pay" bigint,
	"economics_processing" bigint,
	"economics_operating" bigint,
	"economics_margin" bigint,
	"economics_shortfall" bigint,
	"economics_minimum_margin" bigint,
	"subsidy_reserved" bigint,
	"subsidy_used" bigint,
	"subsidy_budget" text,
	"service_fee" bigint DEFAULT 0 NOT NULL,
	"credit" bigint DEFAULT 0 NOT NULL,
	"discount" bigint NOT NULL,
	"promotions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"code" text,
	"commission_pct" double precision DEFAULT 0 NOT NULL,
	"commission" bigint DEFAULT 0 NOT NULL,
	"commission_rule_id" text,
	"review" boolean DEFAULT false NOT NULL,
	"flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"total" bigint NOT NULL,
	"slot" text DEFAULT 'now' NOT NULL,
	"scheduled_for" timestamp (3) with time zone,
	"address_label" text,
	"address_estate" text,
	"address_city" text,
	"address_region" text,
	"address_street" text,
	"address_landmark" text,
	"address_building" text,
	"address_house" text,
	"address_directions" text,
	"address_phone" text,
	"address_location" "point",
	"instructions" text,
	"payment_method" text NOT NULL,
	"payment_status" text DEFAULT 'unpaid' NOT NULL,
	"payment_started_at" timestamp (3) with time zone,
	"status" text DEFAULT 'pending' NOT NULL,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"delivery_mode" text,
	"rider_id" text,
	"delivery_pin_hash" text,
	"proof_photo_key" text,
	"fail_reason" text,
	"close_reason" text,
	"rating" integer,
	"rated_at" timestamp (3) with time zone,
	"delivered_at" timestamp (3) with time zone,
	"client_key" text,
	"refund_requests" integer DEFAULT 0 NOT NULL,
	"told" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "orders_number_unique" UNIQUE("number"),
	CONSTRAINT "orders_customerId_clientKey_unique" UNIQUE("customer_id","client_key"),
	CONSTRAINT "orders_rating_range" CHECK (rating between 1 and 5),
	CONSTRAINT "orders_commission_range" CHECK (commission_pct between 0 and 100),
	CONSTRAINT "orders_adds_up" CHECK (total = subtotal + delivery_fee + service_fee - discount - credit),
	CONSTRAINT "orders_economics" CHECK (num_nulls("economics_fee", "economics_rider_pay", "economics_processing", "economics_operating", "economics_margin", "economics_shortfall", "economics_minimum_margin") in (0, 7)),
	CONSTRAINT "orders_subsidy" CHECK (num_nulls("subsidy_reserved", "subsidy_budget") in (0, 2)),
	CONSTRAINT "orders_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "orders_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "orders_subtotal_not_negative" CHECK ("subtotal" >= 0),
	CONSTRAINT "orders_delivery_fee_not_negative" CHECK ("delivery_fee" >= 0),
	CONSTRAINT "orders_surge_not_negative" CHECK ("surge" >= 0),
	CONSTRAINT "orders_economics_fee_not_negative" CHECK ("economics_fee" >= 0),
	CONSTRAINT "orders_economics_rider_pay_not_negative" CHECK ("economics_rider_pay" >= 0),
	CONSTRAINT "orders_economics_processing_not_negative" CHECK ("economics_processing" >= 0),
	CONSTRAINT "orders_economics_operating_not_negative" CHECK ("economics_operating" >= 0),
	CONSTRAINT "orders_economics_shortfall_not_negative" CHECK ("economics_shortfall" >= 0),
	CONSTRAINT "orders_economics_minimum_margin_not_negative" CHECK ("economics_minimum_margin" >= 0),
	CONSTRAINT "orders_subsidy_reserved_not_negative" CHECK ("subsidy_reserved" >= 0),
	CONSTRAINT "orders_subsidy_used_not_negative" CHECK ("subsidy_used" >= 0),
	CONSTRAINT "orders_service_fee_not_negative" CHECK ("service_fee" >= 0),
	CONSTRAINT "orders_credit_not_negative" CHECK ("credit" >= 0),
	CONSTRAINT "orders_discount_not_negative" CHECK ("discount" >= 0),
	CONSTRAINT "orders_commission_not_negative" CHECK ("commission" >= 0),
	CONSTRAINT "orders_total_not_negative" CHECK ("total" >= 0),
	CONSTRAINT "orders_slot_known" CHECK ("slot" in ('now', 'scheduled')),
	CONSTRAINT "orders_payment_method_known" CHECK ("payment_method" in ('mpesa', 'cash', 'airtel', 'mtn', 'telecel', 'tigo', 'card', 'bank', 'ussd')),
	CONSTRAINT "orders_payment_status_known" CHECK ("payment_status" in ('unpaid', 'processing', 'paid', 'failed', 'refunded')),
	CONSTRAINT "orders_status_known" CHECK ("status" in ('pending', 'accepted', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way', 'delivered', 'cancelled', 'rejected')),
	CONSTRAINT "orders_delivery_mode_known" CHECK ("delivery_mode" in ('kiosk_rider', 'own_staff', 'pickup'))
);
--> statement-breakpoint
CREATE TABLE "product_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"product_id" text NOT NULL,
	"account_id" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "product_reports_productId_accountId_unique" UNIQUE("product_id","account_id"),
	CONSTRAINT "product_reports_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "product_reports_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"section" text NOT NULL,
	"price" bigint NOT NULL,
	"was_price" bigint,
	"variants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"addons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stock" integer DEFAULT 0 NOT NULL,
	"low_stock_at" integer DEFAULT 0 NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"reports" integer DEFAULT 0 NOT NULL,
	"images" text[] DEFAULT '{}'::text[] NOT NULL,
	"flags_prescription" boolean DEFAULT false NOT NULL,
	"flags_age_restricted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "products_stock_left" CHECK (stock >= 0),
	CONSTRAINT "products_low_stock_at_not_negative" CHECK (low_stock_at >= 0),
	CONSTRAINT "products_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "products_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "products_price_not_negative" CHECK ("price" >= 0),
	CONSTRAINT "products_was_price_not_negative" CHECK ("was_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "riders" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"vehicle" text NOT NULL,
	"plate" text,
	"estate" text NOT NULL,
	"status" text DEFAULT 'offline' NOT NULL,
	"last_location" "point",
	"last_seen_at" timestamp (3) with time zone,
	"rating" double precision,
	"on_time_pct" double precision,
	"cash_in_hand" bigint DEFAULT 0 NOT NULL,
	"suspended" boolean DEFAULT false NOT NULL,
	"drops" integer DEFAULT 0 NOT NULL,
	"late_drops" integer DEFAULT 0 NOT NULL,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"emergency_name" text,
	"emergency_phone" text,
	"payout_hold" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "riders_accountId_unique" UNIQUE("account_id"),
	CONSTRAINT "riders_rating_range" CHECK (rating between 0 and 5),
	CONSTRAINT "riders_on_time_range" CHECK (on_time_pct between 0 and 100),
	CONSTRAINT "riders_emergency" CHECK (num_nulls("emergency_name", "emergency_phone") in (0, 2)),
	CONSTRAINT "riders_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "riders_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "riders_vehicle_known" CHECK ("vehicle" in ('motorbike', 'bicycle', 'tuktuk', 'car', 'van')),
	CONSTRAINT "riders_status_known" CHECK ("status" in ('offline', 'online', 'on_delivery')),
	CONSTRAINT "riders_cash_in_hand_not_negative" CHECK ("cash_in_hand" >= 0)
);
--> statement-breakpoint
CREATE TABLE "staff" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"business_id" text NOT NULL,
	"account_id" text NOT NULL,
	"staff_role" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "staff_businessId_accountId_unique" UNIQUE("business_id","account_id"),
	CONSTRAINT "staff_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "staff_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "staff_staff_role_known" CHECK ("staff_role" in ('owner', 'manager', 'cashier', 'order_manager', 'inventory_manager'))
);
--> statement-breakpoint
CREATE TABLE "app_starts" (
	"id" text PRIMARY KEY NOT NULL,
	"day" timestamp (3) with time zone NOT NULL,
	"app" text,
	"platform" text NOT NULL,
	"version" text NOT NULL,
	"starts" integer DEFAULT 0 NOT NULL,
	"broke" integer DEFAULT 0 NOT NULL,
	"timed" integer DEFAULT 0 NOT NULL,
	"within3s" integer DEFAULT 0 NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "app_starts_one_a_day" UNIQUE NULLS NOT DISTINCT("day","app","platform","version"),
	CONSTRAINT "app_starts_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "app_starts_app_known" CHECK ("app" in ('customer', 'business', 'rider')),
	CONSTRAINT "app_starts_platform_known" CHECK ("platform" in ('android', 'ios'))
);
--> statement-breakpoint
CREATE TABLE "countries" (
	"id" text PRIMARY KEY NOT NULL,
	"open" boolean DEFAULT false NOT NULL,
	"checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"opened_at" timestamp (3) with time zone,
	"opened_by" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "countries_id_known" CHECK ("id" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG'))
);
--> statement-breakpoint
CREATE TABLE "faults" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"message" text NOT NULL,
	"detail" text,
	"request_id" text,
	"version" text,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "faults_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "faults_kind_known" CHECK ("kind" in ('server', 'job', 'mpesa', 'money', 'sms', 'push', 'app', 'console'))
);
--> statement-breakpoint
CREATE TABLE "incidents" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"level" text NOT NULL,
	"title" text NOT NULL,
	"detail" text NOT NULL,
	"section" text NOT NULL,
	"open" boolean DEFAULT true NOT NULL,
	"opened_at" timestamp (3) with time zone NOT NULL,
	"closed_at" timestamp (3) with time zone,
	"told_at" timestamp (3) with time zone,
	CONSTRAINT "incidents_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "incidents_level_known" CHECK ("level" in ('critical', 'warning')),
	CONSTRAINT "incidents_section_known" CHECK ("section" in ('overview', 'orders', 'zones', 'businesses', 'approvals', 'riders', 'customers', 'categories', 'products', 'promotions', 'finance', 'payouts', 'transactions', 'refunds', 'disputes', 'support', 'compliance', 'reports', 'health', 'settings'))
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"order_id" text,
	"rider_id" text,
	"provider" text DEFAULT 'mpesa' NOT NULL,
	"method" text DEFAULT 'mpesa' NOT NULL,
	"currency" text NOT NULL,
	"phone" text,
	"amount" bigint NOT NULL,
	"checkout_request_id" text NOT NULL,
	"checkout_url" text,
	"merchant_request_id" text,
	"mpesa_receipt" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"result_code" text,
	"raw_callback" jsonb,
	"verified_at" timestamp (3) with time zone,
	"last_checked_at" timestamp (3) with time zone,
	"returned" boolean,
	"simulated" boolean DEFAULT false NOT NULL,
	"simulated_outcome" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "payments_checkoutRequestId_unique" UNIQUE("checkout_request_id"),
	CONSTRAINT "payments_mpesaReceipt_unique" UNIQUE("mpesa_receipt"),
	CONSTRAINT "payments_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "payments_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "payments_provider_known" CHECK ("provider" in ('mpesa', 'airtel', 'mtn', 'paystack')),
	CONSTRAINT "payments_method_known" CHECK ("method" in ('mpesa', 'cash', 'airtel', 'mtn', 'telecel', 'tigo', 'card', 'bank', 'ussd')),
	CONSTRAINT "payments_currency_known" CHECK ("currency" in ('KES', 'UGX', 'TZS', 'RWF', 'GHS', 'NGN')),
	CONSTRAINT "payments_amount_not_negative" CHECK ("amount" >= 0),
	CONSTRAINT "payments_status_known" CHECK ("status" in ('pending', 'confirmed', 'failed', 'expired')),
	CONSTRAINT "payments_simulated_outcome_known" CHECK ("simulated_outcome" in ('paid', 'wrong_pin'))
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"order_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"kind" text DEFAULT 'complaint' NOT NULL,
	"borne_by" text,
	"business_view" text,
	"business_part" bigint DEFAULT 0 NOT NULL,
	"commission_back" bigint DEFAULT 0 NOT NULL,
	"decided_by" text,
	"note" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "refunds_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "refunds_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "refunds_amount_not_negative" CHECK ("amount" >= 0),
	CONSTRAINT "refunds_status_known" CHECK ("status" in ('requested', 'approved', 'declined', 'paid')),
	CONSTRAINT "refunds_kind_known" CHECK ("kind" in ('complaint', 'cancelled', 'overpayment')),
	CONSTRAINT "refunds_borne_by_known" CHECK ("borne_by" in ('business', 'kiosk')),
	CONSTRAINT "refunds_business_view_known" CHECK ("business_view" in ('agrees', 'disagrees')),
	CONSTRAINT "refunds_business_part_not_negative" CHECK ("business_part" >= 0),
	CONSTRAINT "refunds_commission_back_not_negative" CHECK ("commission_back" >= 0)
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"order_id" text,
	"message" text NOT NULL,
	"kind" text DEFAULT 'support' NOT NULL,
	"role" text DEFAULT 'customer' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"outcome" text,
	"owner" text,
	"reply" text,
	"resolved_by" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "tickets_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "tickets_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "tickets_kind_known" CHECK ("kind" in ('support', 'dispute', 'safety')),
	CONSTRAINT "tickets_role_known" CHECK ("role" in ('customer', 'business', 'rider')),
	CONSTRAINT "tickets_status_known" CHECK ("status" in ('open', 'resolved'))
);
--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_user_id_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favourites" ADD CONSTRAINT "favourites_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favourites" ADD CONSTRAINT "favourites_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_uses" ADD CONSTRAINT "promotion_uses_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_uses" ADD CONSTRAINT "promotion_uses_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_moves" ADD CONSTRAINT "credit_moves_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_moves" ADD CONSTRAINT "credit_moves_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reverses_ledger_entries_id_fk" FOREIGN KEY ("reverses") REFERENCES "public"."ledger_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_lots" ADD CONSTRAINT "point_lots_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_lots" ADD CONSTRAINT "point_lots_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_moves" ADD CONSTRAINT "point_moves_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_moves" ADD CONSTRAINT "point_moves_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_id_accounts_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_friend_id_accounts_id_fk" FOREIGN KEY ("friend_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_decided_by_admin_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_parent_id_businesses_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "counter_sales" ADD CONSTRAINT "counter_sales_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "counter_sales" ADD CONSTRAINT "counter_sales_by_accounts_id_fk" FOREIGN KEY ("by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "counter_sales" ADD CONSTRAINT "counter_sales_voided_by_accounts_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_baskets" ADD CONSTRAINT "group_baskets_host_id_accounts_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_baskets" ADD CONSTRAINT "group_baskets_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_accounts_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_commission_rule_id_commission_rules_id_fk" FOREIGN KEY ("commission_rule_id") REFERENCES "public"."commission_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reports" ADD CONSTRAINT "product_reports_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reports" ADD CONSTRAINT "product_reports_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "riders" ADD CONSTRAINT "riders_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff" ADD CONSTRAINT "staff_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff" ADD CONSTRAINT "staff_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_decided_by_admin_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_sessions_admin_user_id_index" ON "admin_sessions" USING btree ("admin_user_id");--> statement-breakpoint
CREATE INDEX "audit_logs_at_index" ON "audit_logs" USING btree ("at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_logs_actor_at_index" ON "audit_logs" USING btree ("actor","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "addresses_account_id_index" ON "addresses" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "promotions_one_active_code" ON "promotions" USING btree ("country","code") WHERE "promotions"."active";--> statement-breakpoint
CREATE INDEX "promotions_business_id_active_index" ON "promotions" USING btree ("business_id","active");--> statement-breakpoint
CREATE INDEX "stock_moves_business_id_created_at_index" ON "stock_moves" USING btree ("business_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "stock_moves_product_id_created_at_index" ON "stock_moves" USING btree ("product_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_one_active" ON "jobs" USING btree ("rider_id") WHERE "jobs"."status" in ('accepted', 'picked_up');--> statement-breakpoint
CREATE INDEX "jobs_business_id_index" ON "jobs" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "jobs_status_created_at_index" ON "jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "jobs_rider_id_created_at_index" ON "jobs" USING btree ("rider_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "jobs_drops_index" ON "jobs" USING gin ("drops" jsonb_path_ops);--> statement-breakpoint
CREATE INDEX "location_pings_job_id_at_index" ON "location_pings" USING btree ("job_id","at");--> statement-breakpoint
CREATE INDEX "location_pings_at_index" ON "location_pings" USING btree ("at");--> statement-breakpoint
CREATE INDEX "uploads_account_id_index" ON "uploads" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "ad_events_at_index" ON "ad_events" USING btree ("at");--> statement-breakpoint
CREATE INDEX "campaigns_business_id_index" ON "campaigns" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "campaigns_status_placement_starts_at_ends_at_index" ON "campaigns" USING btree ("status","placement","starts_at","ends_at");--> statement-breakpoint
CREATE INDEX "commission_rules_effective_from_id_index" ON "commission_rules" USING btree ("effective_from" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "config_versions_country_key_effective_from_id_index" ON "config_versions" USING btree ("country","key","effective_from" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "credit_moves_account_id_index" ON "credit_moves" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_country_at_index" ON "ledger_entries" USING btree ("country","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ledger_entries_business_id_at_index" ON "ledger_entries" USING btree ("business_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ledger_entries_rider_id_at_index" ON "ledger_entries" USING btree ("rider_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ledger_entries_order_id_index" ON "ledger_entries" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_debit_index" ON "ledger_entries" USING btree ("debit");--> statement-breakpoint
CREATE INDEX "ledger_entries_credit_index" ON "ledger_entries" USING btree ("credit");--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_one_open" ON "payouts" USING btree ("payee_id") WHERE "payouts"."status" in ('waiting', 'sending', 'unknown', 'failed') and "payouts"."payee_type" in ('business', 'rider');--> statement-breakpoint
CREATE INDEX "payouts_request_id_index" ON "payouts" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "payouts_status_created_at_index" ON "payouts" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "payouts_payee_type_payee_id_created_at_index" ON "payouts" USING btree ("payee_type","payee_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "point_lots_account_id_expires_at_index" ON "point_lots" USING btree ("account_id","expires_at");--> statement-breakpoint
CREATE INDEX "point_moves_account_id_index" ON "point_moves" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "referrals_referrer_id_index" ON "referrals" USING btree ("referrer_id");--> statement-breakpoint
CREATE INDEX "accounts_deletion_purge_after_index" ON "accounts" USING btree ("deletion_purge_after") WHERE "accounts"."deletion_purge_after" is not null;--> statement-breakpoint
CREATE INDEX "rate_limits_expires_at_index" ON "rate_limits" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "role_grants_role_status_updated_at_index" ON "role_grants" USING btree ("role","status","updated_at");--> statement-breakpoint
CREATE INDEX "sessions_account_id_index" ON "sessions" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "sessions_parent_hash_index" ON "sessions" USING btree ("parent_hash");--> statement-breakpoint
CREATE INDEX "sessions_spent_index" ON "sessions" USING gin ("spent");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_index" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "sign_in_events_phone_hash_at_index" ON "sign_in_events" USING btree ("phone_hash","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sign_in_events_device_hash_at_index" ON "sign_in_events" USING btree ("device_hash","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sign_in_events_ip_hash_at_index" ON "sign_in_events" USING btree ("ip_hash","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sign_in_events_kind_at_index" ON "sign_in_events" USING btree ("kind","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sign_in_events_expires_at_index" ON "sign_in_events" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "businesses_location_index" ON "businesses" USING gist ("location");--> statement-breakpoint
CREATE INDEX "businesses_country_status_category_estate_index" ON "businesses" USING btree ("country","status","category","estate");--> statement-breakpoint
CREATE INDEX "businesses_parent_id_index" ON "businesses" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "counter_sales_business_id_created_at_index" ON "counter_sales" USING btree ("business_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_business_id_created_at_index" ON "orders" USING btree ("business_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_customer_id_created_at_index" ON "orders" USING btree ("customer_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_rider_id_created_at_index" ON "orders" USING btree ("rider_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_country_created_at_index" ON "orders" USING btree ("country","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_status_payment_status_created_at_index" ON "orders" USING btree ("status","payment_status","created_at");--> statement-breakpoint
CREATE INDEX "orders_status_updated_at_index" ON "orders" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "orders_delivered_at_index" ON "orders" USING btree ("delivered_at" DESC NULLS LAST) WHERE "orders"."delivered_at" is not null;--> statement-breakpoint
CREATE INDEX "products_business_id_section_name_index" ON "products" USING btree ("business_id","section","name");--> statement-breakpoint
CREATE INDEX "riders_country_status_last_seen_at_index" ON "riders" USING btree ("country","status","last_seen_at");--> statement-breakpoint
CREATE INDEX "staff_account_id_index" ON "staff" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "faults_kind_at_index" ON "faults" USING btree ("kind","at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "incidents_one_open" ON "incidents" USING btree ("key") WHERE "incidents"."open";--> statement-breakpoint
CREATE INDEX "incidents_opened_at_index" ON "incidents" USING btree ("opened_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_pending" ON "payments" USING btree ("order_id") WHERE "payments"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "payments_order_id_created_at_index" ON "payments" USING btree ("order_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "payments_status_created_at_index" ON "payments" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "payments_country_created_at_index" ON "payments" USING btree ("country","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "refunds_order_id_index" ON "refunds" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "refunds_status_created_at_index" ON "refunds" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tickets_account_id_index" ON "tickets" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "tickets_status_created_at_index" ON "tickets" USING btree ("status","created_at" DESC NULLS LAST);