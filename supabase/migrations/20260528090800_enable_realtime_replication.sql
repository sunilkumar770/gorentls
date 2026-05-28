-- Enable Supabase Realtime replication for key interactive tables
alter publication supabase_realtime add table 
  public.messages, 
  public.conversations, 
  public.bookings, 
  public.notifications, 
  public.owner_kyc_applications;
