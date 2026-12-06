ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS district text;
ALTER TABLE public.opportunities ADD COLUMN IF NOT EXISTS district text;
ALTER TABLE public.client_requirements ADD COLUMN IF NOT EXISTS district text;

CREATE INDEX IF NOT EXISTS properties_district_currency_idx ON public.properties (district, currency) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS opportunities_district_currency_idx ON public.opportunities (district, currency) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS client_requirements_district_currency_idx ON public.client_requirements (district, currency) WHERE archived_at IS NULL;
