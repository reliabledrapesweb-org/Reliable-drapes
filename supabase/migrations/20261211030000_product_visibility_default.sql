-- Match products_visible_to_check after dealer visibility was removed.
-- Existing products retain their current visibility.
ALTER TABLE public.products ALTER COLUMN visible_to SET DEFAULT ARRAY['customer']::text[];
