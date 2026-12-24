import unittest
from pathlib import Path
from unittest.mock import patch
from tempfile import TemporaryDirectory
import json
import re
import replay as r

def tap(n):
    return '1..'+str(n)+'\n'+'\n'.join('ok '+str(i)+' - case' for i in range(1,n+1))

def rpc_json():
    def row(s):
        if s == 'process_refund_split':
            return {'name': s, 'args': ['p_booking_id','p_refund_amount','p_reason','p_rp_refund_id'],
                    'arg_modes': None, 'definer': True,
                    'arg_types': ['uuid','numeric','text','text'],
                    'anon': False, 'authenticated': False, 'service_role': False}
        if s == 'finalize_refund_claim_and_split':
            return {'name': s, 'args': ['p_outbox_id','p_claim_token','p_booking_id','p_refund_amount','p_reason','p_rp_refund_id',
                                       'applied','reason'],
                    'arg_modes': ['i','i','i','i','i','i','t','t'], 'definer': True,
                    'arg_types': ['uuid','uuid','uuid','numeric','text','text','boolean','text'],
                    'anon': False, 'authenticated': False, 'service_role': True}
        if s == 'reserve_refund_obligation':
            return {'name': s, 'args': ['p_booking_id','p_payment_id','p_amount_paise','p_reason','p_idempotency_key',
                                       'applied','reason','outbox_id'],
                    'arg_modes': ['i','i','i','i','i','t','t','t'], 'definer': True,
                    'arg_types': ['uuid','text','bigint','text','text','boolean','text','uuid'],
                    'anon': False, 'authenticated': False, 'service_role': True}
        if s == 'admin_cancel_booking_and_reserve_refund':
            return {'name': s, 'args': ['p_booking_id','p_reason','p_enqueue_refund','p_idempotency_key',
                                       'applied','reason','outbox_id','reserved_paise'],
                    'arg_modes': ['i','i','i','i','t','t','t','t'], 'definer': True,
                    'arg_types': ['uuid','text','boolean','text','boolean','text','uuid','bigint'],
                    'anon': False, 'authenticated': False, 'service_role': True}
        return {'name': s, 'args': [], 'anon': False, 'authenticated': False, 'service_role': True}
    return '\n'.join(json.dumps(row(s)) for s in sorted(r.NEEDED))

def metadata():
    return '\n'.join(x+'|1|digest' for x in ['columns','tables','triggers','indexes','routines','constraints'])

class Tests(unittest.TestCase):
    def test_good_plan(self):
        self.assertEqual(r.tap_count(tap(78)),78)
    def test_zero(self):
        self.assertRaises(r.Stop,r.tap_count,'1..0')
    def test_bad_tap(self):
        for v in ['','1..1\nnot ok 1','1..2\nok 1','1..1\nok 1 # SKIP','1..1\nok 1 # TODO',
                  'ok 1','1..1\nok 1\nBail out!','1..2\nok 1\nok 1']:
            with self.subTest(v=v):self.assertRaises(r.Stop,r.tap_count,v)
    def test_shrunk_plan(self):
        self.assertRaises(r.Stop,r.tap_count,tap(9),10)
    def test_missing_or_ambiguous_rpc(self):
        ok=rpc_json()
        r.check_rpc(ok)
        for v in [ok.replace('p_rp_refund_id','legacy'),ok+'\n'+ok,ok.replace('acquire_booking_lock','x')]:
            self.assertRaises(r.Stop,r.check_rpc,v)
    def test_table_rpc_metadata(self):
        good = rpc_json()
        r.check_rpc(good)
        for field, bad in [('arg_modes', ['i']*8), ('arg_types', ['text']*8),
                           ('service_role', None), ('definer', False), ('authenticated', True)]:
            rows = [json.loads(line) for line in good.splitlines()]
            target = next(x for x in rows if x['name'] == 'finalize_refund_claim_and_split')
            target[field] = bad
            with self.subTest(field=field):
                self.assertRaises(r.Stop, r.check_rpc, '\n'.join(map(json.dumps, rows)))

    def test_missing_or_swapped_output(self):
        for outputs in [[], ['reason', 'applied']]:
            rows = [json.loads(line) for line in rpc_json().splitlines()]
            target = next(x for x in rows if x['name'] == 'finalize_refund_claim_and_split')
            target['args'] = target['args'][:6] + outputs
            self.assertRaises(r.Stop, r.check_rpc, '\n'.join(map(json.dumps, rows)))

    def test_refund_psql_cast_outputs(self):
        import concurrency_tests as c
        results = iter([
            (0, '', ''),                                   # setup
            (0, 'false|MISSING_REQUIRED_IDENTIFIER', ''),  # R2a
            (0, 'false|CLAIM_OWNERSHIP_LOST', ''),         # R2b
            (0, '', ''),                                   # R3 update
            (0, 'false|CLAIM_LEASE_EXPIRED', ''),          # R3
            (0, '', ''),                                   # R6 update
            (0, 'false|AMOUNT_MISMATCH', ''),              # R6a
            (0, 'false|AMOUNT_MISMATCH', ''),              # R6b
            (0, 'false|INVALID_REFUND_AMOUNT_PRECISION', ''),  # R6c
            (0, 'false|PROVIDER_REFUND_ID_MISMATCH', ''),  # R7
            (0, '', ''),                                   # R8 update
            (0, 'false|CAPTURED_PAYMENT_NOT_FOUND', ''),   # R8
            (0, '', ''),                                   # R8 restore
            (0, 'true|COMPLETED', ''),                     # R1
            (0, 'COMPLETED|NULL|NULL|rfnd_inv_a', ''),     # R1 verify
            (0, '', ''),                                   # R9 setup
            (1, '', 'ERROR: P0001: REFUND_FINALIZE_UPDATE_CONFLICT'),  # R9 suppressed update raises
            (0, '0', ''),                                  # R9 ledger unchanged
            (0, 'PROCESSING', ''),                         # R9 status unchanged
            (0, '', ''),                                   # R9 drop trigger
            (0, 'true|COMPLETED', ''),                     # R9 normal after drop
            (0, '', ''),                                   # R12 setup
            (0, 'false|PAYMENT_CAP_EXCEEDED', ''),         # R12 8400.01 rejected
            (0, '', ''),                                   # R12 race setup
            (0, 'false|PAYMENT_CAP_EXCEEDED', ''),         # R12 competing 1
            (0, 'false|PAYMENT_CAP_EXCEEDED', ''),         # R12 competing 2
            (0, '', ''),                                   # R12 cancel 2nd
            (0, 'true|COMPLETED', ''),                     # R12 exact 8400.00 wins
            (0, '', ''),                                   # R12 extra 0.01 insert
            (0, 'false|PAYMENT_CAP_EXCEEDED', ''),         # R12 extra 0.01 rejected
            (0, 'false|false|true', ''),                   # R13a finalize_refund_claim_and_split
            (0, 'false|false|false', ''),                  # R13b process_refund_split revoked
        ])
        with patch.object(c, 'psql', side_effect=lambda *_: next(results)):
            result = c.run_refund_finalizer_invariants('offline')
        self.assertEqual(result['status'], 'PASSED', result['checks'])
        self.assertIsNone(next(results, None))

    def test_isolation(self):
        cfg={'NetworkMode':'none'}
        info={'HostConfig':cfg,'Mounts':[]}
        r.guards(info)
        for extra in [{'NetworkMode':'bridge'},{'Binds':['data']},{'Privileged':True},{'PortBindings':{'5432':['x']}}]:
            self.assertRaises(r.Stop,r.guards,dict(info,HostConfig={**cfg,**extra}))
    def test_remote_rejected(self):
        with patch.dict(r.os.environ,{'DOCKER_HOST':'tcp://untrusted.invalid'}):
            self.assertRaises(r.Stop,r.safe_context)
    def test_cleanup(self):
        calls=[]
        cid='a'*64
        def driver(*args,**kwargs):
            calls.append(args)
            if args[0]=='create':return cid
            if args[0]=='inspect':return '[{"HostConfig":{"NetworkMode":"bridge"},"Mounts":[]}]'
        with patch.object(r,'docker',driver),self.assertRaises(r.Stop):
            with r.new_database('image'):self.fail()
        self.assertEqual(calls[-1],('rm','-f','-v',cid))
        self.assertFalse(any(c[0]=='start' for c in calls))
    def test_hidden_output(self):
        with patch.object(r.subprocess,'run',return_value=r.subprocess.CompletedProcess(
                [],1,b'',b'psql:<stdin>:45: ERROR:  23505: fake-sensitive-data')):
            with self.assertRaises(r.Stop) as caught:r.docker('exec')
            self.assertEqual(str(caught.exception),'docker exec failed SQLSTATE 23505 line 45')
    def test_prior_notice_cannot_supply_error_line(self):
        err = (b'psql:<stdin>:110: NOTICE:  00000: ignored\r\n'
               b'psql:<stdin>:206: ERROR:  42809: hidden\r\n'
               b'CONTEXT:  fake-sensitive-data\r\n')
        with patch.object(r.subprocess, 'run', return_value=r.subprocess.CompletedProcess([], 1, b'', err)):
            with self.assertRaises(r.Stop) as caught:
                r.docker('exec')
        self.assertEqual(str(caught.exception), 'docker exec failed SQLSTATE 42809 line 206')

    def test_unlocated_and_unrecognized_errors_do_not_borrow_a_line(self):
        for detail, suffix in [(b'FATAL:  08006: hidden', ' SQLSTATE 08006'),
                               (b'CONTEXT: ERROR:  12345: hidden', '')]:
            err = b'psql:<stdin>:110: NOTICE: ignored\n' + detail
            with patch.object(r.subprocess, 'run', return_value=r.subprocess.CompletedProcess([], 1, b'', err)):
                with self.assertRaises(r.Stop) as caught:
                    r.docker('exec')
            self.assertEqual(str(caught.exception), 'docker exec failed' + suffix)

    def test_cut_failure_records_only_pre_cut_kinds_and_stops(self):
        for upgrade in (False, True):
            with TemporaryDirectory() as d:
                p = Path(d)
                self.setup_files(p)
                record, calls = {}, []
                def sql(b):
                    calls.append(b)
                    if b == r.CUT_PROBE:
                        return 'r|r|v|v|v'
                    if b == b'cut':
                        raise r.Stop('SQLSTATE 42809 line 206')
                with self.assertRaisesRegex(r.Stop, 'SQLSTATE 42809 line 206'):
                    r.replay(sql, *r.inventory(p), upgrade, record)
                self.assertEqual(calls, [b'before'] * 119 + [r.CUT_PROBE, b'cut'])
                self.assertEqual(record['applied'], 119)
                self.assertEqual(record['step'], r.CUT)
                self.assertEqual(record['pre_cut_relkind']['trust_scores'], 'r')
                self.assertEqual(record['pre_cut_relkind']['listing_review_stats'], 'v')

    def test_probe_does_not_disclose_unexpected_text(self):
        self.assertEqual(r.cut_relations(lambda _: 'r|unexpected|v|v|v'), 'unavailable')
        self.assertEqual(r.cut_relations(lambda _: 'r|r|v|v|-')['v_compliance_audit_store_register'], '-')
        def failed(_):
            raise r.Stop('hidden')
        self.assertEqual(r.cut_relations(failed), 'unavailable')

    def setup_files(self,p):
        m=p/'supabase/migrations'
        t=p/'supabase/tests/database'
        m.mkdir(parents=True)
        t.mkdir(parents=True)
        for i in range(119):(m/f'{20260101000000+i}_a.sql').write_bytes(b'before')
        (m/r.CUT).write_bytes(b'cut')
        (m/r.NEXT).write_bytes(b'next')
        for i in range(13):(m/f'{20261211000000+i}_a.sql').write_bytes(b'after')
        (m/r.EXPIRY_MIGRATION).write_bytes(b'expiry')
        (m/r.LATE_CAPTURE_MIGRATION).write_bytes(b'late_capture')
        (m/r.CLAIM_TOKEN_MIGRATION).write_bytes(b'claim_tokens')
        (m/r.FINALIZATION_MIGRATION).write_bytes(b'finalization')
        (m/r.RESERVATION_MIGRATION).write_bytes(b'reservation')
        for k,n in r.SUITES.items():(t/k).write_bytes(tap(n).encode())
        return m,t
    def test_bad_inventory(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            m,t=self.setup_files(p)
            (m/'20261210000000_dup.sql').touch()
            self.assertRaises(r.Stop,r.inventory,p)
            (m/'20261210000000_dup.sql').unlink()
            (m/r.CUT).unlink()
            self.assertRaises(r.Stop,r.inventory,p)
    def test_missing_expiry_migration(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            m,_=self.setup_files(p)
            (m/r.EXPIRY_MIGRATION).unlink()
            self.assertRaises(r.Stop,r.inventory,p)
    def test_missing_claim_token_migration(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            m,_=self.setup_files(p)
            (m/r.CLAIM_TOKEN_MIGRATION).unlink()
            self.assertRaises(r.Stop,r.inventory,p)
    def test_missing_finalization_migration(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            m,_=self.setup_files(p)
            (m/r.FINALIZATION_MIGRATION).unlink()
            self.assertRaises(r.Stop,r.inventory,p)
    def test_missing_reservation_migration(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            m,_=self.setup_files(p)
            (m/r.RESERVATION_MIGRATION).unlink()
            self.assertRaises(r.Stop,r.inventory,p)
    def test_rpc_sql_selects_all_required_rpcs_independently(self):
        rpc_sql = (r.HERE / 'rpc.sql').read_text(encoding='utf-8')
        match = re.search(r"p\.proname\s+IN\s*\(([^)]+)\)", rpc_sql, re.IGNORECASE | re.DOTALL)
        self.assertIsNotNone(match, 'rpc.sql missing p.proname IN (...) clause')
        selected = set(re.findall(r"'([a-z0-9_]+)'", match.group(1)))
        expected_literal = {
            'acquire_booking_lock',
            'confirm_payment_and_booking',
            'create_booking_transaction',
            'transition_booking_status',
            'transition_expired_bookings',
            'process_refund_split',
            'process_payout_split',
            'finalize_refund_claim_and_split',
            'reserve_refund_obligation',
            'admin_cancel_booking_and_reserve_refund',
        }
        self.assertTrue(expected_literal <= selected, f'missing from rpc.sql: {expected_literal - selected}')
        self.assertTrue(r.NEEDED <= selected, f'NEEDED not covered by rpc.sql: {r.NEEDED - selected}')
    def test_missing_suite(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            _,t=self.setup_files(p)
            (t/next(iter(r.SUITES))).unlink()
            self.assertRaises(r.Stop,r.inventory,p)
    def test_missing_expiry_suite(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            _,t=self.setup_files(p)
            (t/'p0_expiry_hold_safety.test.sql').unlink()
            self.assertRaises(r.Stop,r.inventory,p)
    def test_unlisted_suite_rejected(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            _,t=self.setup_files(p)
            (t/'unlisted.test.sql').write_bytes(tap(1).encode())
            self.assertRaises(r.Stop,r.inventory,p)
    def test_shortened_expiry_plan_rejected(self):
        self.assertRaises(r.Stop,r.tap_count,tap(13),14)
    def test_two_paths_simulated(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            self.setup_files(p)
            args=r.inventory(p)
            for upgrade in (False,True):
                calls=[]
                def sql(b):
                    calls.append(b)
                    if b.startswith(b'1..'):return b.decode()
                    if b.startswith(b'SELECT setting'):return 'off'
                    if b==(r.HERE/'compare.sql').read_bytes():return metadata()
                    if b==(r.HERE/'rpc.sql').read_bytes():return rpc_json()
                    return '1'
                record={}
                r.replay(sql,*args,upgrade,record)
                self.assertEqual(record['applied'],139)
                self.assertEqual(sum(record['tests'].values()),133)
                self.assertEqual(calls[119:121], [r.CUT_PROBE, b'cut'])
                self.assertEqual(calls[121]==(r.HERE/'legacy.sql').read_bytes(),upgrade)
                self.assertEqual(calls.count((r.HERE/'preserve.sql').read_bytes()),2 if upgrade else 0)
    def test_fixture_failure(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            self.setup_files(p)
            self.assertRaises(r.Stop,r.replay,lambda b:'0',*r.inventory(p),True,{})
    def test_migration_failure(self):
        with TemporaryDirectory() as d:
            p=Path(d)
            self.setup_files(p)
            record={}
            def fail(b):
                if b==b'next':raise r.Stop('fail')
            self.assertRaises(r.Stop,r.replay,fail,*r.inventory(p),False,record)
            self.assertEqual(record,{'step':r.NEXT,'applied':120})

if __name__=='__main__':unittest.main()
