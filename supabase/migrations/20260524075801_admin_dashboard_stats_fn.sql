-- FILE 2: Admin Dashboard Stats Function
-- SECURITY DEFINER function to retrieve dashboard statistics in a single query

CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS json AS $$
DECLARE
    result json;
    is_admin_user boolean;
BEGIN
    -- 1. Check if user has ADMIN role in auth JWT
    SELECT (auth.jwt()->>'user_type') = 'ADMIN' INTO is_admin_user;
    
    IF is_admin_user IS NOT TRUE THEN
        RAISE EXCEPTION 'Access denied. Admin role required.';
    END IF;

    -- 2. Build and return the statistics JSON object
    SELECT json_build_object(
        'totalUsers', (SELECT COUNT(*) FROM public.users),
        'totalOwners', (SELECT COUNT(*) FROM public.users WHERE user_type = 'OWNER'),
        'totalRenters', (SELECT COUNT(*) FROM public.users WHERE user_type = 'RENTER'),
        'totalListings', (SELECT COUNT(*) FROM public.listings),
        'activeListings', (SELECT COUNT(*) FROM public.listings WHERE is_published = true AND is_available = true),
        'pendingListings', (SELECT COUNT(*) FROM public.listings WHERE is_published = false),
        'totalBookings', (SELECT COUNT(*) FROM public.bookings),
        'activeBookings', (SELECT COUNT(*) FROM public.bookings WHERE booking_status = 'CONFIRMED'),
        'completedBookings', (SELECT COUNT(*) FROM public.bookings WHERE booking_status = 'COMPLETED'),
        'totalRevenue', COALESCE((SELECT SUM(amount) FROM public.payments WHERE status = 'COMPLETED'), 0),
        'platformCommission', COALESCE((SELECT SUM(platform_fee) FROM public.bookings WHERE payment_status = 'COMPLETED' OR payment_status = 'PAID'), 0),
        'pendingKYC', (SELECT COUNT(*) FROM public.user_profiles WHERE kyc_status = 'SUBMITTED'),
        'pendingOwnerVerifications', (SELECT COUNT(*) FROM public.owner_payout_accounts WHERE status = 'PENDING')
    ) INTO result;

    RETURN result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
