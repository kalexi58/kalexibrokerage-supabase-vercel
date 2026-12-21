ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS owner_price numeric(18, 2)
  CONSTRAINT properties_owner_price_nonnegative CHECK (owner_price IS NULL OR owner_price >= 0);

COMMENT ON COLUMN public.properties.owner_price IS 'Confidential owner-required amount. Internal staff only; never include in public property feeds or shared client views.';
