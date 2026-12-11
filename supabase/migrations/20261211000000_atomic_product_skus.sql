-- Apply swaps in one transaction. Any missing product or SKU conflict rolls back both writes.
CREATE OR REPLACE FUNCTION public.update_product_skus(changes jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  affected integer;
BEGIN
  PERFORM p.id FROM public.products p
    JOIN jsonb_to_recordset(changes) AS c(id uuid, sku text) ON c.id = p.id
    ORDER BY p.id FOR UPDATE OF p;

  UPDATE public.products p SET sku = NULL
    FROM jsonb_to_recordset(changes) AS c(id uuid, sku text) WHERE p.id = c.id;
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> jsonb_array_length(changes) THEN
    RAISE EXCEPTION 'Each SKU update must identify a distinct existing product';
  END IF;

  UPDATE public.products p SET sku = c.sku
    FROM jsonb_to_recordset(changes) AS c(id uuid, sku text) WHERE p.id = c.id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_product_skus(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_product_skus(jsonb) TO service_role;
