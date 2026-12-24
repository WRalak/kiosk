-- More history that can be added to and never changed.
DO $$
DECLARE history text;
BEGIN
  FOREACH history IN ARRAY ARRAY['role_access', 'ticket_events', 'case_events', 'consents']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION history_is_final()', history || '_final', history);
  END LOOP;
END $$;
--> statement-breakpoint
-- Notes every change between online, on a delivery and offline, whichever part of the program made it.
CREATE FUNCTION note_rider_shift() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO rider_shifts (id, rider_id, status, at)
  VALUES (substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), NEW.id, NEW.status, now());
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER riders_shift AFTER UPDATE OF status ON riders FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION note_rider_shift();
