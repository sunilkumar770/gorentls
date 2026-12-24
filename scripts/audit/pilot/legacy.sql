-- Synthetic data for an isolated copy after version 20261208193000 only.
-- Adapt setup to the actual pre-upgrade constraints. Keep triggers enabled.
BEGIN;
INSERT INTO public.users(id,email,user_type) VALUES
('dc38a810-bc05-4212-a22d-000000000001','pilot-owner@example.invalid','OWNER'),
('dc38a810-bc05-4212-a22d-000000000002','pilot-renter@example.invalid','RENTER');
INSERT INTO public.listings(id,owner_id,title,city,category,status,price_per_day,security_deposit)
VALUES ('dc38a810-bc05-4212-a22d-000000000003','dc38a810-bc05-4212-a22d-000000000001',
        'Synthetic legacy car','Hyderabad','cars','draft',10000,5000);
INSERT INTO public.bookings
(id,listing_id,renter_id,start_date,end_date,total_days,status,booking_status,
 rental_amount,security_deposit,platform_fee,total_amount,advance_amount,remaining_amount,
 base_rental_paise,deposit_paise,platform_fee_paise,total_trip_paise,
 advance_amount_paise,balance_handover_paise,lock_expires_at)
VALUES
('dc38a810-bc05-4212-a22d-000000000004','dc38a810-bc05-4212-a22d-000000000003',
 'dc38a810-bc05-4212-a22d-000000000002',current_date+10,current_date+11,1,
 'PENDING_PAYMENT','PENDING_PAYMENT',10000,5000,500,15500,7100,8400,
 1000000,500000,50000,1050000,710000,840000,now()+interval '10 minutes');
COMMIT;
