SELECT count(*) FROM public.bookings
WHERE id='dc38a810-bc05-4212-a22d-000000000004'
AND rental_amount=10000 AND security_deposit=5000 AND platform_fee=500
AND total_amount=15500 AND advance_amount=7100 AND remaining_amount=8400
AND base_rental_paise=1000000 AND deposit_paise=500000
AND platform_fee_paise=50000 AND total_trip_paise=1050000
AND advance_amount_paise=710000 AND balance_handover_paise=840000
AND status='PENDING_PAYMENT' AND booking_status='PENDING_PAYMENT';
