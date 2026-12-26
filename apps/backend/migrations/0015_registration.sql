CREATE TABLE "application_events" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"application_id" text NOT NULL,
	"from" text,
	"to" text NOT NULL,
	"by_kind" text NOT NULL,
	"by" text,
	"note" text,
	"detail" text,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "application_events_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "application_events_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "application_events_from_known" CHECK ("from" in ('draft', 'submitted', 'pending_review', 'under_verification', 'info_required', 'approved', 'rejected', 'suspended', 'deactivated')),
	CONSTRAINT "application_events_to_known" CHECK ("to" in ('draft', 'submitted', 'pending_review', 'under_verification', 'info_required', 'approved', 'rejected', 'suspended', 'deactivated')),
	CONSTRAINT "application_events_by_kind_known" CHECK ("by_kind" in ('applicant', 'staff', 'system'))
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"reference" text NOT NULL,
	"account_id" text NOT NULL,
	"role" text NOT NULL,
	"kind" text DEFAULT 'registration' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"step" integer DEFAULT 0 NOT NULL,
	"form" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"id_sealed" text,
	"id_hash" text,
	"asked" text[] DEFAULT '{}'::text[] NOT NULL,
	"note" text,
	"submitted_at" timestamp (3) with time zone,
	"reviewer_id" text,
	"review_started_at" timestamp (3) with time zone,
	"decided_by" text,
	"decided_at" timestamp (3) with time zone,
	"business_id" text,
	"rider_id" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "applications_reference_unique" UNIQUE("reference"),
	CONSTRAINT "applications_accountId_role_kind_unique" UNIQUE("account_id","role","kind"),
	CONSTRAINT "applications_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "applications_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "applications_role_known" CHECK ("role" in ('business', 'rider')),
	CONSTRAINT "applications_kind_known" CHECK ("kind" in ('registration', 'change')),
	CONSTRAINT "applications_status_known" CHECK ("status" in ('draft', 'submitted', 'pending_review', 'under_verification', 'info_required', 'approved', 'rejected', 'suspended', 'deactivated'))
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"account_id" text NOT NULL,
	"app" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"path" text,
	"read_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "notices_id_shape" CHECK ("id" ~ '^[0-9a-f]{24}$'),
	CONSTRAINT "notices_country_known" CHECK ("country" in ('KE', 'UG', 'TZ', 'RW', 'GH', 'NG')),
	CONSTRAINT "notices_app_known" CHECK ("app" in ('customer', 'business', 'rider'))
);
--> statement-breakpoint
ALTER TABLE "role_access" DROP CONSTRAINT "role_access_powers_known";--> statement-breakpoint
ALTER TABLE "riders" DROP CONSTRAINT "riders_vehicle_known";--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "areas" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "pay_phone" text;--> statement-breakpoint
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_reviewer_id_admin_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_decided_by_admin_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_events_application_id_at_index" ON "application_events" USING btree ("application_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "applications_one_id" ON "applications" USING btree ("country","role","id_hash") WHERE kind = 'registration' and status not in ('draft', 'rejected');--> statement-breakpoint
CREATE INDEX "applications_role_status_submitted_at_index" ON "applications" USING btree ("role","status","submitted_at");--> statement-breakpoint
CREATE INDEX "applications_id_hash_index" ON "applications" USING btree ("id_hash");--> statement-breakpoint
CREATE INDEX "applications_business_id_index" ON "applications" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "applications_rider_id_index" ON "applications" USING btree ("rider_id");--> statement-breakpoint
CREATE INDEX "notices_account_id_app_created_at_index" ON "notices" USING btree ("account_id","app","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notices_created_at_index" ON "notices" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "role_access" ADD CONSTRAINT "role_access_powers_known" CHECK ("powers" <@ array['prices', 'payouts', 'refunds', 'ledger', 'cash', 'tills', 'verify_businesses', 'verify_riders', 'suspend', 'dispatch', 'staff', 'restricted', 'licences', 'admins_create', 'admins_update', 'admins_suspend', 'admins_delete', 'reveal', 'locate', 'approve', 'messages', 'safety', 'privacy', 'jobs', 'exports']::text[]);--> statement-breakpoint
ALTER TABLE "riders" ADD CONSTRAINT "riders_vehicle_known" CHECK ("vehicle" in ('motorbike', 'bicycle', 'on_foot', 'tuktuk', 'car', 'van'));--> statement-breakpoint
CREATE TRIGGER application_events_final BEFORE UPDATE OR DELETE ON "application_events" FOR EACH ROW EXECUTE FUNCTION history_is_final();--> statement-breakpoint
-- Businesses and riders from before registrations had a record of their own get one, with what is already known. It
-- approves nobody: it only writes down where each stands. The test data uses it too.
CREATE FUNCTION file_registrations() RETURNS void LANGUAGE sql AS $$
  WITH known AS (
    SELECT g.*, coalesce(b.parent_id, b.id) AS shop_id
    FROM role_grants g LEFT JOIN businesses b ON b.id = g.business_id
    WHERE g.role = 'rider' OR (g.role = 'business' AND coalesce(g.staff_role, 'owner') = 'owner')
  ), filed AS (
    INSERT INTO applications (id, country, reference, account_id, role, kind, status, form, documents, note, submitted_at,
      decided_by, decided_at, business_id, rider_id, created_at, updated_at)
    SELECT substr(md5('application ' || g.id), 1, 24), g.country,
      CASE g.role WHEN 'business' THEN 'KB-' ELSE 'KR-' END || upper(substr(md5('reference ' || g.id), 1, 8)),
      g.account_id, g.role, 'registration',
      CASE WHEN g.status = 'pending' THEN 'pending_review' WHEN g.status = 'rejected' THEN 'rejected'
        WHEN (b.status = 'suspended' AND NOT b.licence_stop) OR r.suspended THEN 'suspended' ELSE 'approved' END,
      jsonb_strip_nulls(CASE g.role WHEN 'business' THEN jsonb_build_object(
          'ownerName', nullif(a.name, ''), 'name', b.name, 'category', b.category, 'subcategories', to_jsonb(b.subcategories),
          'estate', b.estate, 'landmark', b.landmark, 'opensAt', b.opens_at, 'closesAt', b.closes_at,
          'deliveryModes', to_jsonb(b.delivery_modes), 'phone', b.phone, 'till', b.till, 'tillKind', b.till_kind, 'kraPin', b.kra_pin,
          'pin', CASE WHEN b.location IS NOT NULL THEN jsonb_build_object('lng', b.location[0], 'lat', b.location[1]) END)
        ELSE jsonb_build_object('legalName', nullif(a.name, ''), 'estate', r.estate, 'vehicle', r.vehicle, 'plate', r.plate,
          'emergencyName', r.emergency_name, 'emergencyPhone', r.emergency_phone) END),
      coalesce((SELECT jsonb_agg(jsonb_build_object('type', d ->> 'type', 'fileKey', d ->> 'fileKey', 'at', g.created_at))
        FROM jsonb_array_elements(coalesce(b.documents, r.documents)) d), '[]'::jsonb),
      g.note, g.created_at, g.decided_by, g.decided_at, b.id, r.id, g.created_at, g.updated_at
    FROM known g JOIN accounts a ON a.id = g.account_id
      LEFT JOIN businesses b ON b.id = g.shop_id LEFT JOIN riders r ON r.id = g.rider_id
    WHERE (b.id IS NOT NULL OR r.id IS NOT NULL) AND NOT coalesce(b.review, false)
    ON CONFLICT DO NOTHING
    RETURNING id, country, status, created_at
  )
  INSERT INTO application_events (id, country, application_id, "to", by_kind, detail, at)
  SELECT substr(md5('filed ' || id), 1, 24), country, id, status, 'system', 'Registered before this history was kept', created_at
  FROM filed;
$$;--> statement-breakpoint
SELECT file_registrations();--> statement-breakpoint
-- Deciding registrations used to come with being able to change the page. Roles that were changed in the console keep it.
INSERT INTO role_access (id, role, sections, manage, powers, without, by, reason, at)
SELECT substr(md5('verify ' || id), 1, 24), role, sections, manage,
  powers || CASE WHEN 'approvals' = ANY (coalesce(manage, sections)) THEN array['verify_businesses'] ELSE '{}' END
    || CASE WHEN 'riders' = ANY (coalesce(manage, sections)) THEN array['verify_riders'] ELSE '{}' END,
  without, 'system:update', 'Deciding registrations became a permission of its own', now()
FROM (SELECT DISTINCT ON (role) * FROM role_access ORDER BY role, at DESC, id DESC) latest
WHERE coalesce(manage, sections) && array['approvals', 'riders'];
