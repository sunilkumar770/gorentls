-- Local schema comparison. Return only counts and digests. Never dump raw SQL to CI.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
WITH items(kind,record) AS (
 SELECT 'columns',jsonb_build_array(table_name,column_name,data_type,udt_name,
  column_default,is_nullable,is_identity,generation_expression)::text
 FROM information_schema.columns WHERE table_schema='public'
 UNION ALL
 SELECT 'constraints',jsonb_build_array(conrelid::regclass::text,conname,
  pg_get_constraintdef(oid),convalidated)::text FROM pg_constraint
 WHERE connamespace='public'::regnamespace
 UNION ALL
 SELECT 'indexes',jsonb_build_array(tablename,indexname,indexdef)::text
 FROM pg_indexes WHERE schemaname='public'
 UNION ALL
 SELECT 'triggers',jsonb_build_array(pg_get_triggerdef(oid),tgenabled)::text
 FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN
 (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace)
 UNION ALL
 SELECT 'tables',jsonb_build_array(relname,relrowsecurity,relforcerowsecurity,
 relacl,pg_get_userbyid(relowner))::text FROM pg_class
 WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v')
 UNION ALL
 SELECT 'policies',to_jsonb(p)::text FROM pg_policies p WHERE schemaname='public'
 UNION ALL
 SELECT 'routines',jsonb_build_array(pg_get_functiondef(oid),proacl,pg_get_userbyid(proowner))::text
 FROM pg_proc WHERE pronamespace='public'::regnamespace AND prokind IN ('f','p')
 UNION ALL
 SELECT 'enums',jsonb_build_array(t.typname,e.enumlabel,e.enumsortorder)::text
 FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typnamespace='public'::regnamespace
)
SELECT kind,count(*),encode(sha256(convert_to(string_agg(record,E'\n' ORDER BY record COLLATE "C"),'UTF8')),'hex')
FROM items GROUP BY kind ORDER BY kind;
ROLLBACK;
