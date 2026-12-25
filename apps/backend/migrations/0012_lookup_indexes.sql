CREATE INDEX "role_grants_business_id_index" ON "role_grants" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "role_grants_rider_id_index" ON "role_grants" USING btree ("rider_id");--> statement-breakpoint
CREATE INDEX "payments_rider_id_created_at_index" ON "payments" USING btree ("rider_id","created_at" DESC NULLS LAST);