-- Metadata only. Compare on the same major version, role set and search path.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SELECT json_build_object(
  'name', p.proname,
  'identity', pg_get_function_identity_arguments(p.oid),
  'args', p.proargnames,
  'arg_modes', p.proargmodes,
  'arg_types', ARRAY(
    SELECT format_type(a.type_oid, NULL)
    FROM unnest(COALESCE(p.proallargtypes, p.proargtypes::oid[]))
      WITH ORDINALITY AS a(type_oid, pos)
    ORDER BY a.pos
  ),
  'returns', pg_get_function_result(p.oid),
  'owner', pg_get_userbyid(p.proowner),
  'definer', p.prosecdef,
  'anon', has_function_privilege('anon',p.oid,'EXECUTE'),
  'authenticated', has_function_privilege('authenticated',p.oid,'EXECUTE'),
  'service_role', has_function_privilege('service_role',p.oid,'EXECUTE'),
  'config', p.proconfig,
  'body_sha256', encode(sha256(convert_to(replace(pg_get_functiondef(p.oid),
                   E'\r\n',E'\n'),'UTF8')),'hex')
)
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prokind='f' AND p.proname IN
 ('acquire_booking_lock','confirm_payment_and_booking','create_booking_transaction',
  'transition_booking_status','transition_expired_bookings','expire_pending_bookings',
  'process_refund_split','process_payout_split','sync_booking_status_column',
  'finalize_refund_claim_and_split','reserve_refund_obligation',
  'admin_cancel_booking_and_reserve_refund')
ORDER BY p.proname,pg_get_function_identity_arguments(p.oid);
ROLLBACK;
