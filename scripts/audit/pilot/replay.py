"""GoRentls disposable database check. Python 3.10+. No DB URLs or shared targets."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
IMAGE = 'supabase/postgres:17.6.1.136'
CUT = '20261208193000_sprint4b_rls_security_and_payout_unification.sql'
NEXT = '20261210000000_multi_unit_fleet_calendar.sql'
EXPIRY_MIGRATION = '20261224000000_p0_expiry_hold_safety.sql'
LATE_CAPTURE_MIGRATION = '20261224010000_p0_late_capture_recovery.sql'
CLAIM_TOKEN_MIGRATION = '20261224020000_p0_worker_claim_tokens.sql'
FINALIZATION_MIGRATION = '20261224030000_p0_transactional_worker_finalization.sql'
RESERVATION_MIGRATION = '20261224040000_p0_refund_reservation_and_cancel_rpc.sql'
SUITES = {'phase1_owner_compliance.test.sql': 78,
          'phase2_security_isolation_and_negative_gates.test.sql': 10,
          'p0_expiry_hold_safety.test.sql': 14,
          'p0_late_capture_recovery.test.sql': 31}
NEEDED = {'acquire_booking_lock','confirm_payment_and_booking','create_booking_transaction',
          'transition_booking_status','transition_expired_bookings','process_refund_split',
          'process_payout_split','finalize_refund_claim_and_split',
          'reserve_refund_obligation','admin_cancel_booking_and_reserve_refund'}

class Stop(Exception):
    pass

def require(condition, reason):
    if not condition:
        raise Stop(reason)

def inventory(root):
    files = sorted((root/'supabase/migrations').glob('*.sql'),key=lambda p:p.name)
    names = [p.name for p in files]
    versions = [n.split('_')[0] for n in names]
    require(all(re.fullmatch(r'[0-9]{12,14}_[A-Za-z0-9_]+\.sql',n) for n in names),
            'invalid migration name')
    require(len(set(versions)) == len(files),'duplicate migration version')
    require(CUT in names,'missing upgrade boundary')
    boundary = names.index(CUT)+1
    require(names[boundary:boundary+1] == [NEXT], 'recheck the legacy boundary')
    require(boundary==120 and len(files)>=139, 'baseline migration count changed')
    require(EXPIRY_MIGRATION in names,'missing required expiry hold safety migration')
    require(LATE_CAPTURE_MIGRATION in names,'missing required late-capture recovery migration')
    require(CLAIM_TOKEN_MIGRATION in names,'missing required worker claim token migration')
    require(FINALIZATION_MIGRATION in names,'missing required transactional worker finalization migration')
    require(RESERVATION_MIGRATION in names,'missing required refund reservation and cancel migration')
    tests = sorted((root/'supabase/tests/database').glob('*.test.sql'))
    discovered = {p.name for p in tests}
    require(set(SUITES) <= discovered,'missing required pgTAP suite')
    require(discovered <= set(SUITES),'unlisted pgTAP suite detected; register explicit minimum plan in SUITES')
    require(all(p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root)
                for p in files+tests),'unexpected SQL path')
    return files,boundary,tests

def tap_count(output,minimum=1):
    lines = [x.strip() for x in output.splitlines()]
    plans = [int(x[3:]) for x in lines if re.fullmatch(r'1\.\.[0-9]+',x)]
    require(not any(re.search(r'^(?:not ok\b|Bail out!)|#\s*(skip|todo)\b',x,re.I)
                    for x in lines),'failed, skipped, TODO or aborted pgTAP case')
    seq = [int(m[1]) for x in lines if (m:=re.match(r'^ok\s+(\d+)\b',x))]
    require(len(plans)==1 and plans[0]>=minimum and len(seq)==plans[0] and
            all(n==i for i,n in enumerate(seq,1)),'missing or incomplete pgTAP results')
    return len(seq)

def docker(*args, data=None, timeout=80, env=None):
    try:
        cp = subprocess.run(['docker',*args],input=data,capture_output=True,timeout=timeout,env=env)
    except (OSError,subprocess.TimeoutExpired):
        raise Stop('Docker unavailable or command timed out') from None
    if cp.returncode:
        # Take both fields from one diagnostic. Never echo SQL, notices or context.
        error = re.search(
            rb'^(?:psql:<stdin>:(\d{1,9}):[ \t]*)?(?:ERROR|FATAL):[ \t]+([A-Z0-9]{5}):',
            cp.stderr, re.MULTILINE)
        message = 'docker '+args[0]+' failed'
        if error:
            message += ' SQLSTATE '+error[2].decode()
            if error[1]:
                message += ' line '+error[1].decode()
        raise Stop(message)
    return cp.stdout.decode('utf-8').strip()

def safe_context():
    require(not os.getenv('DOCKER_HOST'),'unset DOCKER_HOST and use local Docker Desktop')
    endpoint=docker('context','inspect','--format','{{.Endpoints.docker.Host}}')
    require(endpoint.startswith(('unix:///','npipe:////./pipe/')), 'local Docker context required')
    require(docker('info','--format','{{.OSType}}')=='linux','use Linux containers')

def check_rpc(output):
    rows = [json.loads(x) for x in output.splitlines() if x]
    require(NEEDED <= {x['name'] for x in rows},'missing required RPC')
    # RETURNS TABLE puts output names in proargnames too. Check modes and
    # ordered types, including the results, rather than discarding extra names.
    def verify(name, names, types, modes, service):
        matches = [x for x in rows if x['name'] == name]
        require(len(matches) == 1, name + ' missing or overloaded')
        row = matches[0]
        actual_modes = row.get('arg_modes')
        if actual_modes is None:
            actual_modes = ['i'] * len(row.get('args') or [])
        require(row.get('args') == names and actual_modes == modes and
                row.get('arg_types') == types, name + ' signature mismatch')
        require(row.get('anon') is False and row.get('authenticated') is False and
                row.get('service_role') is service, name + ' grants invalid')
        require(row.get('definer') is True, name + ' must be SECURITY DEFINER')

    split_names = ['p_booking_id', 'p_refund_amount', 'p_reason', 'p_rp_refund_id']
    split_types = ['uuid', 'numeric', 'text', 'text']
    verify('process_refund_split', split_names, split_types, ['i'] * 4, False)
    verify('finalize_refund_claim_and_split',
           ['p_outbox_id', 'p_claim_token'] + split_names + ['applied', 'reason'],
           ['uuid', 'uuid'] + split_types + ['boolean', 'text'],
           ['i'] * 6 + ['t', 't'], True)
    verify('reserve_refund_obligation',
           ['p_booking_id', 'p_payment_id', 'p_amount_paise', 'p_reason', 'p_idempotency_key', 'applied', 'reason', 'outbox_id'],
           ['uuid', 'text', 'bigint', 'text', 'text', 'boolean', 'text', 'uuid'],
           ['i'] * 5 + ['t', 't', 't'], True)
    verify('admin_cancel_booking_and_reserve_refund',
           ['p_booking_id', 'p_reason', 'p_enqueue_refund', 'p_idempotency_key', 'applied', 'reason', 'outbox_id', 'reserved_paise'],
           ['uuid', 'text', 'boolean', 'text', 'boolean', 'text', 'uuid', 'bigint'],
           ['i'] * 4 + ['t', 't', 't', 't'], True)
    return rows

def guards(info):
    cfg=info['HostConfig']
    require(cfg['NetworkMode']=='none' and not cfg.get('PortBindings') and not cfg.get('Privileged')
            and not cfg.get('Binds') and not any(m['Type']=='bind' for m in info['Mounts']),
            'container isolation check failed')

@contextmanager
def new_database(image_id):
    pwd=secrets.token_hex(24)
    env=dict(os.environ, POSTGRES_PASSWORD=pwd, PGPASSWORD=pwd)
    cid=docker('create','--pull=never','--network','none','--log-driver','none',
               '--label','gorentls.disposable=pilot','-e','POSTGRES_PASSWORD','-e','PGPASSWORD',
               '-e','POSTGRES_DB=postgres','-e','JWT_EXP=3600',image_id,
               'postgres','-c','config_file=/etc/postgresql/postgresql.conf',
               '-c','cron.launch_active_jobs=off','-c','cron.log_statement=off',
               '-c','log_statement=none','-c','log_min_error_statement=panic',env=env)
    require(re.fullmatch('[a-f0-9]{64}',cid),'invalid container ID')
    try:
        guards(json.loads(docker('inspect',cid))[0])
        docker('start',cid)
        def sql(content):
            return docker('exec','-i',cid,'psql','-X','-qAtw','-h','/var/run/postgresql',
                          '-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1',
                          '-v','VERBOSITY=verbose','-f','-',data=content)
        # Wait for final postgres server, not the temporary init process.
        sql.cid = cid
        diag = {'state': 'unknown', 'exit_code': 'unknown', 'oom_killed': 'unknown',
                'pid1': 'unknown', 'socket_ready': False, 'sql_probe': False}
        for _ in range(90):
            try:
                state_line = docker('inspect', '--format',
                                    '{{.State.Status}}|{{.State.ExitCode}}|{{.State.OOMKilled}}', cid)
                parts = state_line.split('|')
                if len(parts) == 3:
                    diag['state'], diag['exit_code'], diag['oom_killed'] = parts
                if diag['state'] in ('exited', 'dead'):
                    raise Stop(f"container exited during startup: state={diag['state']} exit_code={diag['exit_code']} oom_killed={diag['oom_killed']} pid1={diag['pid1']} socket_ready={diag['socket_ready']} sql_probe={diag['sql_probe']}")
            except Stop as exc:
                if 'container exited during startup' in str(exc):
                    raise
            try:
                diag['pid1'] = docker('exec', cid, 'cat', '/proc/1/comm')
            except Stop:
                diag['pid1'] = 'unreachable'
            try:
                docker('exec', cid, 'pg_isready', '-U', 'postgres', '-h', '/var/run/postgresql')
                diag['socket_ready'] = True
            except Stop:
                diag['socket_ready'] = False
            try:
                diag['sql_probe'] = (sql(b'SELECT 1;') == '1')
            except Stop:
                diag['sql_probe'] = False
            if diag['pid1'] in ('postgres', '.postgres-wrapp') and diag['socket_ready'] and diag['sql_probe']:
                break
            time.sleep(1)
        else:
            raise Stop(f"image startup failed: state={diag['state']} exit_code={diag['exit_code']} oom_killed={diag['oom_killed']} pid1={diag['pid1']} socket_ready={diag['socket_ready']} sql_probe={diag['sql_probe']}")
        guards(json.loads(docker('inspect',cid))[0])
        if sql(b"SELECT to_regclass('storage.objects') IS NOT NULL;") == 'f':
            # Minimal Supabase Storage bootstrap inside the same isolated --network none container
            # Executed as supabase_admin (database owner in supabase/postgres:17.6.1.136); migrations still run as postgres
            docker('exec','-i',cid,'psql','-X','-qAtw','-h','/var/run/postgresql',
                   '-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1',
                   '-v','VERBOSITY=verbose','-f','-',data=b"""
                CREATE SCHEMA IF NOT EXISTS storage;
                GRANT USAGE, CREATE ON SCHEMA storage TO postgres, supabase_admin, service_role;
                GRANT USAGE ON SCHEMA storage TO anon, authenticated;
                CREATE TABLE IF NOT EXISTS storage.buckets (
                  id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  owner UUID,
                  public BOOLEAN DEFAULT FALSE,
                  avif_autodetection BOOLEAN DEFAULT FALSE,
                  file_size_limit BIGINT,
                  allowed_mime_types TEXT[],
                  created_at TIMESTAMPTZ DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS storage.objects (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  bucket_id TEXT REFERENCES storage.buckets(id),
                  name TEXT,
                  owner UUID,
                  owner_id TEXT,
                  metadata JSONB,
                  created_at TIMESTAMPTZ DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW(),
                  last_accessed_at TIMESTAMPTZ DEFAULT NOW()
                );
                ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
                ALTER TABLE storage.buckets OWNER TO postgres;
                ALTER TABLE storage.objects OWNER TO postgres;
                GRANT ALL ON TABLE storage.buckets, storage.objects TO postgres, service_role;
                GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE storage.buckets, storage.objects TO anon, authenticated;
                CREATE OR REPLACE FUNCTION storage.foldername(name TEXT)
                RETURNS TEXT[] LANGUAGE plpgsql AS $$
                DECLARE _parts TEXT[];
                BEGIN
                  SELECT string_to_array(name, '/') INTO _parts;
                  RETURN _parts[1:array_length(_parts, 1)-1];
                END;
                $$;
                CREATE OR REPLACE FUNCTION storage.filename(name TEXT)
                RETURNS TEXT LANGUAGE plpgsql AS $$
                DECLARE _parts TEXT[];
                BEGIN
                  SELECT string_to_array(name, '/') INTO _parts;
                  RETURN _parts[array_length(_parts, 1)];
                END;
                $$;
                CREATE OR REPLACE FUNCTION storage.extension(name TEXT)
                RETURNS TEXT LANGUAGE plpgsql AS $$
                DECLARE _parts TEXT[]; _filename TEXT;
                BEGIN
                  SELECT string_to_array(name, '/') INTO _parts;
                  SELECT _parts[array_length(_parts, 1)] INTO _filename;
                  RETURN reverse(split_part(reverse(_filename), '.', 1));
                END;
                $$;
            """)
        if sql(b"SELECT to_regprocedure('auth.jwt()') IS NOT NULL;") == 'f':
            # Minimal Supabase GoTrue helper functions inside the same isolated --network none container
            docker('exec','-i',cid,'psql','-X','-qAtw','-h','/var/run/postgresql',
                   '-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1',
                   '-v','VERBOSITY=verbose','-f','-',data=b"""
                CREATE OR REPLACE FUNCTION auth.jwt()
                RETURNS JSONB LANGUAGE sql STABLE AS $$
                  SELECT COALESCE(
                    NULLIF(current_setting('request.jwt.claim', true), ''),
                    NULLIF(current_setting('request.jwt.claims', true), ''),
                    '{}'
                  )::jsonb;
                $$;
                CREATE OR REPLACE FUNCTION auth.role()
                RETURNS TEXT LANGUAGE sql STABLE AS $$
                  SELECT COALESCE(
                    NULLIF(current_setting('request.jwt.claim.role', true), ''),
                    (auth.jwt() ->> 'role')
                  );
                $$;
                CREATE OR REPLACE FUNCTION auth.email()
                RETURNS TEXT LANGUAGE sql STABLE AS $$
                  SELECT COALESCE(
                    NULLIF(current_setting('request.jwt.claim.email', true), ''),
                    (auth.jwt() ->> 'email')
                  );
                $$;
            """)
        probe = sql(b"""SELECT current_setting('server_version_num')::int/10000,
          (SELECT setting FROM pg_settings WHERE name='cron.launch_active_jobs'),
          to_regclass('auth.users') IS NOT NULL, to_regclass('storage.objects') IS NOT NULL,
          to_regrole('authenticated') IS NOT NULL,
          EXISTS(SELECT 1 FROM pg_available_extensions WHERE name='pgtap');""")
        fields=probe.split('|')
        require(len(fields)==6,'incomplete preflight')
        missing=[label for label,actual,expected in zip(
            ['PG17','loaded pg_cron off','auth.users','storage.objects','authenticated','pgTAP'],
            fields,['17','off','t','t','t','t']) if actual!=expected]
        require(not missing,'missing prerequisites: '+', '.join(missing))
        yield sql
    finally:
        docker('rm','-f','-v',cid)

CUT_RELATIONS = ('booking_enquiries', 'trust_scores', 'listing_review_stats',
                 'store_public_ratings', 'v_compliance_audit_store_register')
# The relation names are fixed here. No caller input or row data enters this probe.
CUT_PROBE = ('SELECT ' + ', '.join(
    "COALESCE((SELECT c.relkind::text FROM pg_catalog.pg_class AS c "
    "WHERE c.oid = pg_catalog.to_regclass('public." + name + "')), '-')"
    for name in CUT_RELATIONS) + ';').encode('ascii')

def cut_relations(sql):
    try:
        raw = sql(CUT_PROBE)
    except Stop:
        return 'unavailable'
    fields = raw.split('|') if isinstance(raw, str) else []
    if len(fields) != len(CUT_RELATIONS) or not all(
            re.fullmatch(r'[riStvmcfpI-]', field) for field in fields):
        return 'unavailable'
    return dict(zip(CUT_RELATIONS, fields))

def replay(sql,files,boundary,tests,upgrade,record):
    for i,path in enumerate(files,1):
        record['step']=path.name
        if path.name == CUT:
            # Capture state before any statement in CUT. Only publish it on failure.
            kinds = cut_relations(sql)
            try:
                sql(path.read_bytes())
            except Stop:
                record['pre_cut_relkind'] = kinds
                raise
        else:
            sql(path.read_bytes())
        record['applied']=i
        if upgrade and i==boundary:
            record['step']='legacy fixture'
            sql((HERE/'legacy.sql').read_bytes())
            require(sql((HERE/'preserve.sql').read_bytes())=='1','fixture invalid before upgrade')
    if upgrade:
        record['step']='preservation'
        require(sql((HERE/'preserve.sql').read_bytes())=='1','legacy booking money or status changed')
        record['legacy_preserved']=True
    record['step']='compare definitions'
    require(sql(b"SELECT setting FROM pg_settings WHERE name='cron.launch_active_jobs';")=='off',
            'cron changed')
    meta=sql((HERE/'compare.sql').read_bytes())
    require({'constraints','tables','columns','routines','indexes','triggers'} <=
            {x.split('|')[0] for x in meta.splitlines()},'incomplete schema snapshot')
    rows=check_rpc(sql((HERE/'rpc.sql').read_bytes()))
    record['rpc_count']=len(rows)
    # Omit potentially sensitive definitions. Production metadata stays with the DBA.
    record['rpc_fingerprints']=[{k:x[k] for k in ('name','identity','body_sha256','owner','definer','anon','authenticated','service_role') if k in x}
                                for x in rows]
    record['tests']={}
    for path in tests:
        record['step']=path.name
        record['tests'][path.name]=tap_count(sql(path.read_bytes()),SUITES[path.name])
    require(sum(record['tests'].values())>=sum(SUITES.values()),'total pgTAP assertion count below required floor')
    record['step']='complete'
    return meta,rows

def run(root,result):
    files,cut,tests=inventory(root.resolve())
    result.update(migrations=len(files),cutoff=CUT,after_cut=len(files)-cut)
    safe_context()
    image=docker('image','inspect','--format','{{.Id}}',IMAGE)
    require(re.fullmatch('sha256:[a-f0-9]{64}',image),'missing pinned local image')
    result['image']=image
    snapshots=[]
    for name in ('fresh','upgrade'):
        result[name]={'step':'preflight','applied':0}
        with new_database(image) as sql:
            snapshots.append(replay(sql,files,cut,tests,name=='upgrade',result[name]))
    require(snapshots[0]==snapshots[1],'fresh/upgrade schema or RPC differences')
    result['status']='LOCAL_CHECKS_PASSED'

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--root',type=Path,default=Path.cwd())
    opts=p.parse_args()
    result={'status':'HOLD','live_drift':'not_checked'}
    try:
        run(opts.root,result)
    except Stop as e:
        result['error']=str(e)
    except Exception as e:
        result['error']=type(e).__name__
    print(json.dumps(result,sort_keys=True))
    sys.exit(0 if result['status']=='LOCAL_CHECKS_PASSED' else 1)
