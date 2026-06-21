-- ================================================================
-- RPC: create_establishment_with_owner
--
-- Why a thin wrapper instead of full implementation here?
-- Migration 001 already added an AFTER INSERT trigger
-- (handle_new_establishment, SECURITY DEFINER) that atomically
-- creates the owner membership. The RPC simply provides a typed,
-- named interface the Next.js client can call via supabase.rpc().
-- Both the RPC INSERT and the trigger fire in the same transaction,
-- so the whole operation is still atomic.
-- ================================================================

CREATE OR REPLACE FUNCTION create_establishment_with_owner(
  p_name text,
  p_slug text
)
RETURNS establishments
LANGUAGE plpgsql
SECURITY INVOKER   -- runs as the authenticated caller; RLS on establishments applies
SET search_path = public
AS $$
DECLARE
  v_result establishments;
BEGIN
  -- Triggers handle_new_establishment() → inserts owner membership
  INSERT INTO establishments (name, slug)
  VALUES (p_name, p_slug)
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

-- Revoke from public, grant to authenticated only
REVOKE EXECUTE ON FUNCTION create_establishment_with_owner(text, text) FROM public;
GRANT  EXECUTE ON FUNCTION create_establishment_with_owner(text, text) TO authenticated;
