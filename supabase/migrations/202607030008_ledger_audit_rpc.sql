-- Create SQL RPC check_ledger_imbalances to audit and find ledger imbalances
CREATE OR REPLACE FUNCTION public.check_ledger_imbalances()
RETURNS TABLE (booking_id UUID, total_balance NUMERIC)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT lt.booking_id, SUM(lt.amount) as total_balance
  FROM public.ledger_transactions lt
  GROUP BY lt.booking_id
  HAVING SUM(lt.amount) != 0;
END;
$$;
