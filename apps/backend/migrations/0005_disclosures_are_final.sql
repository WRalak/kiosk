-- What an authority was given can be added to and never changed.
CREATE TRIGGER disclosures_final BEFORE UPDATE OR DELETE ON disclosures FOR EACH ROW EXECUTE FUNCTION history_is_final();
