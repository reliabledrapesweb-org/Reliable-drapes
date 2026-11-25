-- Canonicalize product SKUs so uniqueness cannot be bypassed with casing.
--
-- The application uppercases and trims SKUs on write, but the original unique
-- index compared raw text. This migration:
--   1. fails loudly if two existing SKUs only differ by case/whitespace,
--   2. normalizes every stored SKU to UPPER(BTRIM(sku)),
--   3. enforces canonical form with a CHECK constraint, and
--   4. replaces the case-sensitive unique index with a case-insensitive one.

DO $$
DECLARE
  conflicting_sku text;
BEGIN
  SELECT UPPER(BTRIM(sku))
    INTO conflicting_sku
    FROM products
   WHERE sku IS NOT NULL
   GROUP BY UPPER(BTRIM(sku))
  HAVING COUNT(*) > 1
   LIMIT 1;

  IF conflicting_sku IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot normalize product SKUs: more than one product uses SKU "%" (ignoring case/whitespace). Resolve the duplicate first.',
      conflicting_sku;
  END IF;
END $$;

UPDATE products
   SET sku = UPPER(BTRIM(sku))
 WHERE sku IS NOT NULL
   AND sku <> UPPER(BTRIM(sku));

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS products_sku_canonical_check;

ALTER TABLE products
  ADD CONSTRAINT products_sku_canonical_check
  CHECK (sku IS NULL OR sku = UPPER(BTRIM(sku)));

DROP INDEX IF EXISTS products_sku_unique_idx;

CREATE UNIQUE INDEX products_sku_unique_idx
  ON products (UPPER(BTRIM(sku)))
 WHERE sku IS NOT NULL;
