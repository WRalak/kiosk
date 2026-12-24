-- History can be added to and never changed: not by a bug, not by a script, not by a person at the console.
CREATE FUNCTION history_is_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% can only be added to', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
DO $$
DECLARE history text;
BEGIN
  FOREACH history IN ARRAY ARRAY['ledger_entries', 'audit_logs', 'config_versions', 'commission_rules', 'credit_moves', 'point_moves', 'stock_moves']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION history_is_final()', history || '_final', history);
  END LOOP;
END $$;
