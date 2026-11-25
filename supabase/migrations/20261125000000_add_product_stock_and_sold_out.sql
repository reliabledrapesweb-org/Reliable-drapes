-- Product stock tracking + manual sold-out override.
--
-- Semantics:
--   stock_quantity IS NULL  -> stock is not tracked (always available)
--   stock_quantity >= 1     -> available while stock lasts
--   stock_quantity = 0      -> automatically sold out
--   is_sold_out = true      -> manually sold out, even when stock remains
--
-- Effective availability is computed in app code (src/lib/utils/availability.ts):
--   is_sold_out || (stock_quantity IS NOT NULL AND stock_quantity <= 0)

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS stock_quantity integer,
  ADD COLUMN IF NOT EXISTS is_sold_out boolean NOT NULL DEFAULT false;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS products_stock_quantity_nonnegative;

ALTER TABLE products
  ADD CONSTRAINT products_stock_quantity_nonnegative
  CHECK (stock_quantity IS NULL OR stock_quantity >= 0);

CREATE INDEX IF NOT EXISTS idx_products_is_sold_out
  ON products (is_sold_out);

CREATE INDEX IF NOT EXISTS idx_products_stock_quantity
  ON products (stock_quantity);

-- Guards stock decrement so it runs at most once per order, even when the
-- Razorpay verify route and webhook race each other.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS stock_decremented_at timestamptz;

-- Atomically decrement tracked stock for every product in an order.
-- Untracked products (stock_quantity IS NULL) are left untouched.
CREATE OR REPLACE FUNCTION public.decrement_product_stock(p_items JSONB)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.products AS p
  SET stock_quantity = GREATEST(p.stock_quantity - ordered.quantity, 0)
  FROM (
    SELECT
      (item->>'product_id')::UUID AS product_id,
      SUM(COALESCE((item->>'quantity')::INT, 0)) AS quantity
    FROM jsonb_array_elements(p_items) AS item
    GROUP BY 1
  ) AS ordered
  WHERE p.id = ordered.product_id
    AND p.stock_quantity IS NOT NULL;
END;
$$;
