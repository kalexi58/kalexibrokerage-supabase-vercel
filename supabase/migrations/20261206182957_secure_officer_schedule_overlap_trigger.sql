CREATE OR REPLACE FUNCTION public.prevent_officer_schedule_overlap()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  conflict_found boolean := false;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.officer_id::text, 0));

  IF TG_TABLE_NAME = 'officer_appointments' THEN
    IF NEW.status IN ('pending', 'confirmed') THEN
      SELECT
        EXISTS (
          SELECT 1 FROM public.officer_appointments a
          WHERE a.officer_id = NEW.officer_id
            AND a.id <> NEW.id
            AND a.status IN ('pending', 'confirmed')
            AND tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(NEW.starts_at, NEW.ends_at, '[)')
        )
        OR EXISTS (
          SELECT 1 FROM public.officer_programmes p
          WHERE p.officer_id = NEW.officer_id
            AND p.status = 'scheduled'
            AND tstzrange(p.starts_at, p.ends_at, '[)') && tstzrange(NEW.starts_at, NEW.ends_at, '[)')
        )
      INTO conflict_found;
    END IF;
  ELSE
    IF NEW.status = 'scheduled' THEN
      SELECT
        EXISTS (
          SELECT 1 FROM public.officer_programmes p
          WHERE p.officer_id = NEW.officer_id
            AND p.id <> NEW.id
            AND p.status = 'scheduled'
            AND tstzrange(p.starts_at, p.ends_at, '[)') && tstzrange(NEW.starts_at, NEW.ends_at, '[)')
        )
        OR EXISTS (
          SELECT 1 FROM public.officer_appointments a
          WHERE a.officer_id = NEW.officer_id
            AND a.status IN ('pending', 'confirmed')
            AND tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(NEW.starts_at, NEW.ends_at, '[)')
        )
      INTO conflict_found;
    END IF;
  END IF;

  IF conflict_found THEN
    RAISE EXCEPTION
      'This officer already has an appointment or programme during the selected time.'
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END;
$function$
;
