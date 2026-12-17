DO $$
DECLARE r record; l record; v_count integer;
BEGIN
  FOR r IN
    SELECT id,agent_id,tokens_used,created_at
    FROM public.agent_redemptions
    ORDER BY created_at,id
  LOOP
    v_count:=0;
    FOR l IN
      SELECT id,reference_id
      FROM public.agent_token_ledger
      WHERE agent_id=r.agent_id
        AND entry_type='earned'
        AND reference_type='client'
        AND reference_id IS NOT NULL
        AND created_at<=r.created_at
        AND NOT EXISTS (
          SELECT 1 FROM public.agent_redemption_client_allocations x
          WHERE x.token_ledger_id=agent_token_ledger.id
        )
      ORDER BY created_at,id
      LIMIT r.tokens_used
    LOOP
      INSERT INTO public.agent_redemption_client_allocations(redemption_id,agent_id,token_ledger_id,client_id)
      VALUES(r.id,r.agent_id,l.id,l.reference_id)
      ON CONFLICT (token_ledger_id) DO NOTHING;
      v_count:=v_count+1;
    END LOOP;
    IF v_count<r.tokens_used THEN
      RAISE NOTICE 'Historical redemption % has % of % token client links available.',r.id,v_count,r.tokens_used;
    END IF;
  END LOOP;
END $$;