-- Treat 07xxxxxxxx, 7xxxxxxxx and +2567xxxxxxxx as the same phone number.
CREATE OR REPLACE FUNCTION public.normalize_phone_number(_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  WITH digits AS (
    SELECT regexp_replace(coalesce(_phone, ''), '[^0-9]', '', 'g') AS value
  )
  SELECT CASE
    WHEN value = '' THEN NULL
    WHEN length(value) = 10 AND left(value, 1) = '0' THEN '256' || substr(value, 2)
    WHEN length(value) = 9 AND left(value, 1) = '7' THEN '256' || value
    ELSE value
  END
  FROM digits;
$$;
