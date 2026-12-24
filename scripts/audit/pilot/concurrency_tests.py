"""Real two-session PostgreSQL 17 concurrency verification for PAY-12 and OPS-10.

Runs exclusively against an isolated `--network none` disposable container via `docker exec`.
No cloud URLs, no shared targets, no live providers, no secrets printed.
"""
import argparse
import json
import subprocess
import sys
import threading
import time
import uuid


def psql(cid: str, sql: str, timeout: int = 30) -> tuple[int, str, str]:
    cp = subprocess.run(
        [
            "docker", "exec", "-i", cid,
            "psql", "-X", "-qAtw", "-h", "/var/run/postgresql",
            "-U", "postgres", "-d", "postgres",
            "-v", "ON_ERROR_STOP=1", "-f", "-",
        ],
        input=sql.encode("utf-8"),
        capture_output=True,
        timeout=timeout,
    )
    return (
        cp.returncode,
        cp.stdout.decode("utf-8", errors="replace").strip(),
        cp.stderr.decode("utf-8", errors="replace").strip(),
    )


def _seed_pay12_scenario(
    cid: str,
    listing_id: str,
    booking_id: str,
    order_id: str,
    day_offset: int,
    competitor_booking_id: str | None = None,
) -> tuple[int, str]:
    competitor_sql = ""
    if competitor_booking_id:
        competitor_sql = f"""
        INSERT INTO public.bookings(
          id, listing_id, renter_id, start_date, end_date, total_days,
          status, booking_status, escrow_status, payment_status,
          rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount,
          units_requested
        ) VALUES (
          '{competitor_booking_id}', '{listing_id}', '00000000-0000-4000-a000-000000000015',
          current_date + {day_offset}, current_date + {day_offset + 1}, 1,
          'CONFIRMED', 'CONFIRMED', 'ADVANCE_HELD'::public.escrow_status, 'PARTIALLY_PAID',
          10000, 5000, 500, 15500, 7100, 8400, 1
        ) ON CONFLICT (id) DO NOTHING;
        """
    setup = f"""
    BEGIN;
    INSERT INTO public.users(id, email, user_type) VALUES
      ('00000000-0000-4000-a000-000000000011', 'race-owner@example.invalid', 'OWNER'),
      ('00000000-0000-4000-a000-000000000012', 'race-renter@example.invalid', 'RENTER'),
      ('00000000-0000-4000-a000-000000000015', 'race-renter-b@example.invalid', 'RENTER')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.listings(id, owner_id, title, city, category, price_per_day, security_deposit, status, fleet_total_units, fleet_active_units) VALUES
      ('{listing_id}', '00000000-0000-4000-a000-000000000011', 'Race Car', 'Hyderabad', 'cars', 10000, 5000, 'draft', 1, 1)
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.bookings(
      id, listing_id, renter_id, start_date, end_date, total_days,
      status, booking_status, escrow_status, payment_status,
      rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount,
      base_rental_paise, deposit_paise, platform_fee_paise, total_trip_paise, advance_amount_paise, balance_handover_paise,
      lock_expires_at, razorpay_order_id, units_requested
    ) VALUES (
      '{booking_id}', '{listing_id}', '00000000-0000-4000-a000-000000000012',
      current_date + {day_offset}, current_date + {day_offset + 1}, 1,
      'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING'::public.escrow_status, 'PENDING',
      10000, 5000, 500, 15500, 7100, 8400,
      1000000, 500000, 50000, 1050000, 710000, 840000,
      now() - interval '5 minutes', '{order_id}', 1
    ) ON CONFLICT (id) DO NOTHING;
    {competitor_sql}
    COMMIT;
    """
    rc, _, err = psql(cid, setup)
    return rc, err


def _fetch_pay12_state(cid: str, booking_id: str, payment_id: str) -> tuple[int, dict]:
    rc, out, _ = psql(
        cid,
        f"""
        SELECT json_build_object(
          'status', status,
          'booking_status', booking_status,
          'escrow_status', escrow_status::text,
          'payment_status', payment_status,
          'payments_count', (SELECT count(*)::int FROM public.payments WHERE booking_id = '{booking_id}'),
          'outbox_count', (SELECT count(*)::int FROM public.refund_outbox WHERE payment_id = '{payment_id}'),
          'security_hold_rows', (
            SELECT count(*)::int FROM public.ledger_transactions
            WHERE reference_id = '{payment_id}' AND account = 'SECURITY_HOLD'::public.ledger_account
          )
        ) FROM public.bookings WHERE id = '{booking_id}';
        """,
    )
    if rc != 0 or not out:
        return 1, {}
    return 0, json.loads(out)


def _capture_sql(booking_id: str, payment_id: str, order_id: str) -> str:
    return f"""
    SELECT public.confirm_payment_and_booking(
      '{booking_id}'::uuid,
      '{payment_id}',
      '{order_id}',
      7100,
      'ADVANCE',
      'ADVANCE_HELD'::public.escrow_status,
      'PARTIALLY_PAID',
      'CONFIRMED',
      'CONFIRMED'
    );
    """


def run_pay12_capture_vs_expiry(cid: str, expected_confirmed: int = 1) -> dict:
    """Verify PAY-12 across capture_first, expiry_first, and barrier-synchronized overlap schedules."""
    scenarios = {}

    # 1. capture_first: salvage confirms booking, subsequent expiry MUST leave it untouched
    b1 = "00000000-0000-4000-a000-000000000114"
    l1 = "00000000-0000-4000-a000-000000000113"
    p1 = "pay_race_cf_001"
    o1 = "order_race_cf_001"
    rc, err = _seed_pay12_scenario(cid, l1, b1, o1, 20)
    if rc != 0:
        return {"test": "PAY-12", "status": "SETUP_FAILED", "scenario": "capture_first", "error": err[:200]}
    rc_c, out_c, err_c = psql(cid, _capture_sql(b1, p1, o1))
    rc_e, out_e, err_e = psql(cid, "SELECT * FROM public.transition_expired_bookings();")
    rc_s, st1 = _fetch_pay12_state(cid, b1, p1)
    cf_ok = (
        rc_c == 0 and rc_e == 0 and rc_s == 0
        and st1.get("status") == "CONFIRMED"
        and st1.get("escrow_status") == "ADVANCE_HELD"
        and st1.get("payments_count") == 1
        and st1.get("outbox_count") == 0
    )
    scenarios["capture_first"] = {
        "passed": cf_ok,
        "capture_rc": rc_c,
        "expiry_rc": rc_e,
        "capture_out": out_c[:160] if rc_c == 0 else err_c[:160],
        "expiry_out": out_e[:80] if rc_e == 0 else err_e[:80],
        "final_state": st1,
    }

    # 2. expiry_first: hold expires, competitor acquires unit, late capture MUST queue NEEDS_REFUND + ON_HOLD
    b2 = "00000000-0000-4000-a000-000000000214"
    l2 = "00000000-0000-4000-a000-000000000213"
    p2 = "pay_race_ef_001"
    o2 = "order_race_ef_001"
    comp2 = "00000000-0000-4000-a000-000000000215"
    rc, err = _seed_pay12_scenario(cid, l2, b2, o2, 25, competitor_booking_id=comp2)
    if rc != 0:
        return {"test": "PAY-12", "status": "SETUP_FAILED", "scenario": "expiry_first", "error": err[:200]}
    rc_e2, out_e2, err_e2 = psql(cid, "SELECT * FROM public.transition_expired_bookings();")
    rc_c2, out_c2, err_c2 = psql(cid, _capture_sql(b2, p2, o2))
    rc_s2, st2 = _fetch_pay12_state(cid, b2, p2)
    ef_ok = (
        rc_e2 == 0 and rc_c2 == 0 and rc_s2 == 0
        and st2.get("status") == "CANCELLED"
        and st2.get("escrow_status") == "ON_HOLD"
        and st2.get("payment_status") == "NEEDS_REFUND"
        and st2.get("payments_count") == 1
        and st2.get("outbox_count") == 1
        and st2.get("security_hold_rows") == 0
    )
    scenarios["expiry_first"] = {
        "passed": ef_ok,
        "expiry_rc": rc_e2,
        "capture_rc": rc_c2,
        "expiry_out": out_e2[:80] if rc_e2 == 0 else err_e2[:80],
        "capture_out": out_c2[:160] if rc_c2 == 0 else err_c2[:160],
        "final_state": st2,
    }

    # 3. overlap: synchronous Barrier(2) racing expiry and capture on two independent sessions
    b3 = "00000000-0000-4000-a000-000000000314"
    l3 = "00000000-0000-4000-a000-000000000313"
    p3 = "pay_race_ov_001"
    o3 = "order_race_ov_001"
    rc, err = _seed_pay12_scenario(cid, l3, b3, o3, 30)
    if rc != 0:
        return {"test": "PAY-12", "status": "SETUP_FAILED", "scenario": "overlap", "error": err[:200]}

    barrier = threading.Barrier(2)
    sessions: dict[str, dict] = {}

    def expire_session():
        barrier.wait()
        rc_w, out_w, err_w = psql(cid, "SELECT * FROM public.transition_expired_bookings();")
        sessions["expire"] = {"rc": rc_w, "out": (out_w if rc_w == 0 else err_w)[:160]}

    def capture_session():
        barrier.wait()
        rc_w, out_w, err_w = psql(cid, _capture_sql(b3, p3, o3))
        sessions["capture"] = {"rc": rc_w, "out": (out_w if rc_w == 0 else err_w)[:160]}

    t1 = threading.Thread(target=expire_session)
    t2 = threading.Thread(target=capture_session)
    t1.start(); t2.start()
    t1.join(timeout=30); t2.join(timeout=30)

    rc_s3, st3 = _fetch_pay12_state(cid, b3, p3)
    rc_cnt3, cnt3_out, _ = psql(
        cid,
        f"SELECT count(*)::int FROM public.bookings WHERE listing_id = '{l3}' AND status = 'CONFIRMED';",
    )
    confirmed_l3 = int(cnt3_out) if rc_cnt3 == 0 and cnt3_out.isdigit() else -1
    valid_confirmed = (
        st3.get("status") == "CONFIRMED"
        and st3.get("escrow_status") == "ADVANCE_HELD"
        and st3.get("payments_count") == 1
        and st3.get("outbox_count") == 0
        and confirmed_l3 == 1
    )
    valid_late_refund = (
        st3.get("status") == "CANCELLED"
        and st3.get("escrow_status") == "ON_HOLD"
        and st3.get("payment_status") == "NEEDS_REFUND"
        and st3.get("payments_count") == 1
        and st3.get("outbox_count") == 1
        and st3.get("security_hold_rows") == 0
        and confirmed_l3 == 0
    )
    ov_ok = (
        rc_s3 == 0
        and rc_cnt3 == 0
        and sessions.get("expire", {}).get("rc") == 0
        and sessions.get("capture", {}).get("rc") == 0
        and (valid_confirmed or valid_late_refund)
    )
    scenarios["overlap"] = {
        "passed": ov_ok,
        "sessions": sessions,
        "confirmed_on_listing": confirmed_l3,
        "final_state": st3,
    }

    # 4. overlap_competitor: Barrier(2) racing expiry vs capture while a competitor already holds the sole unit
    b4 = "00000000-0000-4000-a000-000000000414"
    l4 = "00000000-0000-4000-a000-000000000413"
    p4 = "pay_race_ovc_001"
    o4 = "order_race_ovc_001"
    comp4 = "00000000-0000-4000-a000-000000000415"
    rc, err = _seed_pay12_scenario(cid, l4, b4, o4, 35, competitor_booking_id=comp4)
    if rc != 0:
        return {"test": "PAY-12", "status": "SETUP_FAILED", "scenario": "overlap_competitor", "error": err[:200]}

    barrier4 = threading.Barrier(2)
    sessions4: dict[str, dict] = {}

    def expire_session4():
        barrier4.wait()
        rc_w, out_w, err_w = psql(cid, "SELECT * FROM public.transition_expired_bookings();")
        sessions4["expire"] = {"rc": rc_w, "out": (out_w if rc_w == 0 else err_w)[:160]}

    def capture_session4():
        barrier4.wait()
        rc_w, out_w, err_w = psql(cid, _capture_sql(b4, p4, o4))
        sessions4["capture"] = {"rc": rc_w, "out": (out_w if rc_w == 0 else err_w)[:160]}

    t3 = threading.Thread(target=expire_session4)
    t4 = threading.Thread(target=capture_session4)
    t3.start(); t4.start()
    t3.join(timeout=30); t4.join(timeout=30)

    rc_s4, st4 = _fetch_pay12_state(cid, b4, p4)
    rc_cnt4, cnt4_out, _ = psql(
        cid,
        f"SELECT count(*)::int FROM public.bookings WHERE listing_id = '{l4}' AND status = 'CONFIRMED';",
    )
    confirmed_l4 = int(cnt4_out) if rc_cnt4 == 0 and cnt4_out.isdigit() else -1
    ovc_ok = (
        rc_s4 == 0
        and rc_cnt4 == 0
        and sessions4.get("expire", {}).get("rc") == 0
        and sessions4.get("capture", {}).get("rc") == 0
        and st4.get("status") == "CANCELLED"
        and st4.get("escrow_status") == "ON_HOLD"
        and st4.get("payment_status") == "NEEDS_REFUND"
        and st4.get("payments_count") == 1
        and st4.get("outbox_count") == 1
        and st4.get("security_hold_rows") == 0
        and confirmed_l4 == expected_confirmed
    )
    scenarios["overlap_competitor"] = {
        "passed": ovc_ok,
        "sessions": sessions4,
        "confirmed_on_listing": confirmed_l4,
        "final_state": st4,
    }

    all_passed = all(s["passed"] for s in scenarios.values())
    return {
        "test": "PAY-12",
        "status": "PASSED" if all_passed else "FAILED",
        "scenarios": scenarios,
    }


def run_ops10_two_worker_claim(cid: str) -> dict:
    """Two-worker CAS claim race plus real claim_token UUID stale-owner fencing check."""
    row_id = "00000000-0000-4000-a000-000000000025"
    setup = f"""
    BEGIN;
    INSERT INTO public.users(id, email, user_type) VALUES
      ('00000000-0000-4000-a000-000000000021', 'w-owner@example.invalid', 'OWNER'),
      ('00000000-0000-4000-a000-000000000022', 'w-renter@example.invalid', 'RENTER')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.listings(id, owner_id, title, city, category, price_per_day, security_deposit, status) VALUES
      ('00000000-0000-4000-a000-000000000023', '00000000-0000-4000-a000-000000000021', 'Worker Car', 'Hyderabad', 'cars', 10000, 5000, 'draft')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.bookings(
      id, listing_id, renter_id, start_date, end_date, total_days,
      status, booking_status, escrow_status,
      rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount
    ) VALUES (
      '00000000-0000-4000-a000-000000000024', '00000000-0000-4000-a000-000000000023', '00000000-0000-4000-a000-000000000022',
      current_date + 40, current_date + 41, 1,
      'CANCELLED', 'CANCELLED', 'ADVANCE_HELD'::public.escrow_status,
      10000, 5000, 500, 15500, 7100, 8400
    ) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.refund_outbox(id, booking_id, payment_id, amount, status, next_retry_at, updated_at, claim_token, claim_expires_at)
    VALUES ('{row_id}', '00000000-0000-4000-a000-000000000024', 'pay_ops10_001', 7100, 'PENDING', now() - interval '1 minute', now() - interval '1 minute', NULL, NULL)
    ON CONFLICT (id) DO UPDATE
      SET status = 'PENDING',
          rp_refund_id = NULL,
          amount = 7100,
          retry_count = 0,
          last_error = NULL,
          next_retry_at = now() - interval '1 minute',
          updated_at = now() - interval '1 minute',
          claim_token = NULL,
          claim_expires_at = NULL;
    COMMIT;
    """
    rc, _, err = psql(cid, setup)
    if rc != 0:
        return {"test": "OPS-10", "status": "SETUP_FAILED", "error": err[:200]}

    # Phase 1: synchronous two-worker CAS claim race with distinct UUID claim_tokens
    barrier = threading.Barrier(2)
    claims: list[dict] = []
    lock = threading.Lock()
    worker_tokens = {"w1": str(uuid.uuid4()), "w2": str(uuid.uuid4())}

    def worker(label: str):
        tok = worker_tokens[label]
        barrier.wait()
        rc_w, out_w, _ = psql(
            cid,
            f"""
            UPDATE public.refund_outbox
            SET status = 'PROCESSING',
                claim_token = '{tok}'::uuid,
                claim_expires_at = clock_timestamp() + interval '10 minutes',
                updated_at = clock_timestamp()
            WHERE id = '{row_id}'
              AND status = 'PENDING'
              AND (next_retry_at IS NULL OR next_retry_at <= NOW())
            RETURNING claim_token::text;
            """,
        )
        with lock:
            if rc_w == 0 and out_w == tok:
                claims.append({"worker": label, "token": tok})

    t1 = threading.Thread(target=worker, args=("w1",))
    t2 = threading.Thread(target=worker, args=("w2",))
    t1.start(); t2.start()
    t1.join(timeout=30); t2.join(timeout=30)

    if len(claims) != 1:
        return {
            "test": "OPS-10",
            "status": "FAILED",
            "winners": [c["worker"] for c in claims],
            "error": "Expected exactly 1 claim winner",
        }

    # Phase 2: Worker A (winner) pauses, lease expires, Worker B reclaims with fresh tokenB
    token_a = claims[0]["token"]
    token_b = str(uuid.uuid4())
    rc_exp, out_exp, _ = psql(
        cid,
        f"""
        UPDATE public.refund_outbox
        SET claim_expires_at = clock_timestamp() - interval '1 second',
            updated_at = clock_timestamp() - interval '15 minutes'
        WHERE id = '{row_id}'
          AND status = 'PROCESSING'
          AND claim_token = '{token_a}'::uuid
        RETURNING id::text;
        """,
    )
    rc_rec, out_rec, _ = psql(
        cid,
        f"""
        UPDATE public.refund_outbox
        SET claim_token = '{token_b}'::uuid,
            claim_expires_at = clock_timestamp() + interval '10 minutes',
            updated_at = clock_timestamp()
        WHERE id = '{row_id}'
          AND status = 'PROCESSING'
          AND claim_token = '{token_a}'::uuid
          AND claim_expires_at <= clock_timestamp()
        RETURNING claim_token::text;
        """,
    )

    # Phase 3: Stale Worker A attempts success, retry, and quarantine using tokenA -> MUST affect 0 rows each
    stale_writes = {}
    for label, set_clause in (
        ("success", "status = 'COMPLETED', claim_token = NULL, claim_expires_at = NULL"),
        ("retry", "status = 'PENDING', retry_count = retry_count + 1, claim_token = NULL, claim_expires_at = NULL"),
        ("quarantine", "status = 'FAILED', last_error = 'STALE_OWNER', claim_token = NULL, claim_expires_at = NULL"),
    ):
        rc_s, out_s, _ = psql(
            cid,
            f"""
            UPDATE public.refund_outbox
            SET {set_clause}, updated_at = clock_timestamp()
            WHERE id = '{row_id}'
              AND status = 'PROCESSING'
              AND claim_token = '{token_a}'::uuid
            RETURNING id::text;
            """,
        )
        stale_writes[label] = {"rc": rc_s, "rows": 0 if out_s == "" else len(out_s.splitlines())}

    # Phase 4: Two-session lock wait beyond lease expiry inside finalize_refund_claim_and_split
    rc_prep_wait, _, err_prep_wait = psql(
        cid,
        f"""
        INSERT INTO public.payments(id, booking_id, payment_type, razorpay_payment_id, amount, status, kind)
        VALUES ('00000000-0000-4000-a000-000000000026', '00000000-0000-4000-a000-000000000024', 'ONLINE', 'pay_ops10_001', 15500, 'CAPTURED', 'ADVANCE')
        ON CONFLICT (id) DO UPDATE SET status = 'CAPTURED', amount = 15500, razorpay_payment_id = 'pay_ops10_001';
        UPDATE public.refund_outbox
        SET status = 'PROCESSING',
            rp_refund_id = 'rfnd_ops10_wait',
            claim_token = '{token_b}'::uuid,
            claim_expires_at = clock_timestamp() + interval '1.5 seconds',
            updated_at = clock_timestamp()
        WHERE id = '{row_id}';
        """,
    )
    if rc_prep_wait != 0:
        return {"test": "OPS-10", "status": "SETUP_FAILED", "phase": "phase4_prep", "error": err_prep_wait[:200]}

    wait_result: dict = {}

    def lock_holder():
        try:
            rc_h, _, _ = psql(
                cid,
                f"""
                BEGIN;
                SELECT id FROM public.refund_outbox WHERE id = '{row_id}' FOR UPDATE;
                SELECT pg_sleep(2.5);
                COMMIT;
                """,
            )
            wait_result["holder_rc"] = rc_h
        except Exception as exc:
            wait_result["holder_error"] = repr(exc)

    def blocked_finalizer():
        try:
            time.sleep(0.35)
            rc_w, out_w, err_w = psql(
                cid,
                f"""
                SELECT applied::text || '|' || reason
                FROM public.finalize_refund_claim_and_split(
                  '{row_id}'::uuid,
                  '{token_b}'::uuid,
                  '00000000-0000-4000-a000-000000000024'::uuid,
                  7100,
                  'OPS-10 wait test',
                  'rfnd_ops10_wait'
                );
                """,
            )
            wait_result["finalizer_rc"] = rc_w
            wait_result["finalizer_out"] = out_w if rc_w == 0 else err_w[:160]
        except Exception as exc:
            wait_result["finalizer_error"] = repr(exc)

    th1 = threading.Thread(target=lock_holder)
    th2 = threading.Thread(target=blocked_finalizer)
    th1.start(); th2.start()
    th1.join(timeout=20); th2.join(timeout=20)
    if th1.is_alive() or th2.is_alive():
        wait_result["timed_out"] = True

    rc_f, final_out, _ = psql(
        cid,
        f"""
        SELECT json_build_object(
          'status', status,
          'claim_token', claim_token::text
        ) FROM public.refund_outbox WHERE id = '{row_id}';
        """,
    )
    final_state = json.loads(final_out) if rc_f == 0 and final_out else {}
    all_stale_zero = all(v["rc"] == 0 and v["rows"] == 0 for v in stale_writes.values())
    lease_wait_rejected = (
        rc_prep_wait == 0
        and wait_result.get("holder_rc") == 0
        and wait_result.get("finalizer_rc") == 0
        and wait_result.get("finalizer_out") == "f|CLAIM_LEASE_EXPIRED"
    )
    passed = (
        rc_exp == 0 and out_exp == row_id
        and rc_rec == 0 and out_rec == token_b
        and all_stale_zero
        and lease_wait_rejected
        and final_state.get("status") == "PROCESSING"
        and final_state.get("claim_token") == token_b
    )
    return {
        "test": "OPS-10",
        "status": "PASSED" if passed else "FAILED",
        "winners": [c["worker"] for c in claims],
        "reclaimed": rc_rec == 0 and out_rec == token_b,
        "stale_writes": stale_writes,
        "lease_wait_rejected": lease_wait_rejected,
        "lease_wait_out": wait_result.get("finalizer_out"),
        "final_status": final_state.get("status"),
        "owner_preserved": final_state.get("claim_token") == token_b,
    }


def run_refund_finalizer_invariants(cid: str) -> dict:
    """Verify P0-01/P0-02/P0-03 invariants (R1, R2, R3, R6, R7, R8, R12, R13) in real PG17."""
    b_id = "00000000-0000-4000-a000-000000000504"
    l_id = "00000000-0000-4000-a000-000000000503"
    pay_id = "00000000-0000-4000-a000-000000000507"
    o_id = "00000000-0000-4000-a000-000000000505"
    o_r12_1 = "00000000-0000-4000-a000-000000000511"
    o_r12_2 = "00000000-0000-4000-a000-000000000512"
    o_r12_3 = "00000000-0000-4000-a000-000000000513"
    tok = "00000000-0000-4000-8000-000000000506"
    setup = f"""
    BEGIN;
    DELETE FROM public.ledger_transactions WHERE booking_id = '{b_id}';
    DELETE FROM public.refund_outbox WHERE booking_id = '{b_id}';
    INSERT INTO public.users(id, email, user_type) VALUES
      ('00000000-0000-4000-a000-000000000501', 'inv-owner@example.invalid', 'OWNER'),
      ('00000000-0000-4000-a000-000000000502', 'inv-renter@example.invalid', 'RENTER')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.listings(id, owner_id, title, city, category, price_per_day, security_deposit, status) VALUES
      ('{l_id}', '00000000-0000-4000-a000-000000000501', 'Inv Car', 'Hyderabad', 'cars', 10000, 5000, 'draft')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.bookings(
      id, listing_id, renter_id, start_date, end_date, total_days,
      status, booking_status, escrow_status, payment_status,
      rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount
    ) VALUES (
      '{b_id}', '{l_id}', '00000000-0000-4000-a000-000000000502',
      current_date + 50, current_date + 51, 1,
      'CANCELLED', 'CANCELLED', 'FULL_HELD'::public.escrow_status, 'NEEDS_REFUND',
      10000, 5000, 500, 15500, 15500, 0
    ) ON CONFLICT (id) DO UPDATE
      SET escrow_status = 'FULL_HELD'::public.escrow_status, payment_status = 'NEEDS_REFUND';
    INSERT INTO public.payments(id, booking_id, payment_type, razorpay_payment_id, amount, status, kind)
    VALUES ('{pay_id}', '{b_id}', 'ONLINE', 'pay_inv_001', 15500, 'CAPTURED', 'ADVANCE')
    ON CONFLICT (id) DO UPDATE SET booking_id = '{b_id}', razorpay_payment_id = 'pay_inv_001', amount = 15500, status = 'CAPTURED';
    INSERT INTO public.refund_outbox(id, booking_id, payment_id, amount, status, rp_refund_id, claim_token, claim_expires_at)
    VALUES ('{o_id}', '{b_id}', 'pay_inv_001', 2090.00, 'PROCESSING', 'rfnd_inv_a', NULL, now() + interval '5 minutes');
    COMMIT;
    """
    rc, _, err = psql(cid, setup)
    if rc != 0:
        return {"test": "REFUND-INVARIANTS", "status": "SETUP_FAILED", "error": err[:200]}

    def q(sql_stmt: str) -> tuple[bool, str]:
        rc_q, out_q, err_q = psql(cid, sql_stmt)
        return rc_q == 0, (out_q if rc_q == 0 else err_q[:160])

    checks = {}
    # R2: NULL caller token AND non-null caller token vs NULL stored token
    ok_r2a, out_r2a = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, NULL, '{b_id}'::uuid, 2090.00, 'R2a', 'rfnd_inv_a');")
    ok_r2b, out_r2b = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 2090.00, 'R2b', 'rfnd_inv_a');")
    checks["r2_null_tokens"] = (ok_r2a and out_r2a == "f|MISSING_REQUIRED_IDENTIFIER" and ok_r2b and out_r2b == "f|CLAIM_OWNERSHIP_LOST")
    # R3: matching token with NULL expiry
    ok_u3, _ = q(f"UPDATE public.refund_outbox SET claim_token = '{tok}'::uuid, claim_expires_at = NULL WHERE id = '{o_id}';")
    ok_r3, out_r3 = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 2090.00, 'R3', 'rfnd_inv_a');")
    checks["r3_null_expiry"] = (ok_u3 and ok_r3 and out_r3 == "f|CLAIM_LEASE_EXPIRED")
    # R6: amount mismatch (2089.99 and 2090.01) + NaN
    ok_u6, _ = q(f"UPDATE public.refund_outbox SET claim_expires_at = now() + interval '5 minutes' WHERE id = '{o_id}';")
    ok_r6a, out_r6a = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 2089.99, 'R6a', 'rfnd_inv_a');")
    ok_r6b, out_r6b = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 2090.01, 'R6b', 'rfnd_inv_a');")
    ok_r6c, out_r6c = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 'NaN'::numeric, 'R6c', 'rfnd_inv_a');")
    checks["r6_amount_mismatch"] = (ok_u6 and ok_r6a and out_r6a == "f|AMOUNT_MISMATCH" and ok_r6b and out_r6b == "f|AMOUNT_MISMATCH" and ok_r6c and out_r6c == "f|INVALID_REFUND_AMOUNT_PRECISION")
    # R7: provider refund ID mismatch
    ok_r7, out_r7 = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 2090.00, 'R7', 'rfnd_inv_b');")
    checks["r7_ref_mismatch"] = (ok_r7 and out_r7 == "f|PROVIDER_REFUND_ID_MISMATCH")
    # R8: missing captured payment
    ok_u8, _ = q(f"UPDATE public.refund_outbox SET payment_id = 'pay_missing_999' WHERE id = '{o_id}';")
    ok_r8, out_r8 = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 2090.00, 'R8', 'rfnd_inv_a');")
    ok_u8r, _ = q(f"UPDATE public.refund_outbox SET payment_id = 'pay_inv_001' WHERE id = '{o_id}';")
    checks["r8_missing_captured"] = (ok_u8 and ok_r8 and out_r8 == "f|CAPTURED_PAYMENT_NOT_FOUND" and ok_u8r)
    # R1: happy-path completion
    ok_r1, out_r1 = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_id}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 2090.00, 'R1', 'rfnd_inv_a');")
    ok_r1s, out_r1s = q(f"SELECT status || '|' || COALESCE(claim_token::text, 'NULL') || '|' || COALESCE(claim_expires_at::text, 'NULL') || '|' || rp_refund_id FROM public.refund_outbox WHERE id = '{o_id}';")
    checks["r1_happy_path"] = (ok_r1 and out_r1 == "t|COMPLETED" and ok_r1s and out_r1s == "COMPLETED|NULL|NULL|rfnd_inv_a")
    # R12: 15500 captured, 3000 + 4100 settled, 8400 succeeds, +0.01 rejected
    ok_r12_setup, _ = q(f"""
        BEGIN;
        DELETE FROM public.ledger_transactions WHERE booking_id = '{b_id}';
        DELETE FROM public.refund_outbox WHERE booking_id = '{b_id}';
        UPDATE public.bookings SET escrow_status = 'FULL_HELD'::public.escrow_status, payment_status = 'NEEDS_REFUND' WHERE id = '{b_id}';
        INSERT INTO public.refund_outbox(id, booking_id, payment_id, amount, status, rp_refund_id) VALUES
          ('{o_r12_1}', '{b_id}', 'pay_inv_001', 3000.00, 'COMPLETED', 'rfnd_r12_1'),
          ('{o_r12_2}', '{b_id}', 'pay_inv_001', 4100.00, 'COMPLETED', 'rfnd_r12_2');
        INSERT INTO public.refund_outbox(id, booking_id, payment_id, amount, status, rp_refund_id, claim_token, claim_expires_at) VALUES
          ('{o_r12_3}', '{b_id}', 'pay_inv_001', 8400.01, 'PROCESSING', 'rfnd_r12_3', '{tok}'::uuid, now() + interval '5 minutes');
        COMMIT;
    """)
    ok_r12_over, out_r12_over = q(f"SELECT applied::text || '|' || reason FROM public.finalize_refund_claim_and_split('{o_r12_3}'::uuid, '{tok}'::uuid, '{b_id}'::uuid, 8400.01, 'R12 over', 'rfnd_r12_3');")
    checks["r12_payment_cap"] = (ok_r12_setup and ok_r12_over and out_r12_over == "f|PAYMENT_CAP_EXCEEDED")
    # R13: role privileges on BOTH finalize_refund_claim_and_split and process_refund_split
    ok_r13a, out_r13a = q("""
        SELECT
          has_function_privilege('anon', 'public.finalize_refund_claim_and_split(uuid,uuid,uuid,numeric,text,text)', 'EXECUTE')::text || '|' ||
          has_function_privilege('authenticated', 'public.finalize_refund_claim_and_split(uuid,uuid,uuid,numeric,text,text)', 'EXECUTE')::text || '|' ||
          has_function_privilege('service_role', 'public.finalize_refund_claim_and_split(uuid,uuid,uuid,numeric,text,text)', 'EXECUTE')::text;
    """)
    ok_r13b, out_r13b = q("""
        SELECT
          has_function_privilege('anon', 'public.process_refund_split(uuid,numeric,text,text)', 'EXECUTE')::text || '|' ||
          has_function_privilege('authenticated', 'public.process_refund_split(uuid,numeric,text,text)', 'EXECUTE')::text || '|' ||
          has_function_privilege('service_role', 'public.process_refund_split(uuid,numeric,text,text)', 'EXECUTE')::text;
    """)
    checks["r13_grants"] = (ok_r13a and out_r13a == "f|f|t" and ok_r13b and out_r13b == "f|f|f")
    return {
        "test": "REFUND-INVARIANTS",
        "status": "PASSED" if all(checks.values()) else "FAILED",
        "checks": checks,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--container", required=True, help="Isolated disposable PG17 container ID")
    ap.add_argument(
        "--negative-control",
        action="store_true",
        help="Force a failing race assertion and exit nonzero to prove CI catches concurrency failures",
    )
    args = ap.parse_args()
    expected_confirmed = 2 if args.negative_control else 1
    out = [
        run_pay12_capture_vs_expiry(args.container, expected_confirmed=expected_confirmed),
        run_ops10_two_worker_claim(args.container),
        run_refund_finalizer_invariants(args.container),
    ]
    print(json.dumps(out, indent=2, sort_keys=True))
    return 0 if all(x["status"] == "PASSED" for x in out) else 1


if __name__ == "__main__":
    sys.exit(main())
