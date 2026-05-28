-- supabase/migrations/20260528093600_sync_conversation_timestamp.sql
CREATE OR REPLACE FUNCTION public.handle_new_message_sync()
RETURNS TRIGGER AS $$
DECLARE
  v_renter_id UUID;
  v_owner_id UUID;
BEGIN
  -- Get conversation participants to see who the recipient is
  SELECT renter_id, owner_id INTO v_renter_id, v_owner_id
  FROM public.conversations
  WHERE id = NEW.conversation_id;

  -- Update conversation last message details, timestamp, and increment appropriate unread count
  IF NEW.sender_id = v_renter_id THEN
    UPDATE public.conversations
    SET 
      last_message = NEW.message_text,
      last_message_at = NEW.created_at,
      updated_at = NOW(),
      owner_unread = owner_unread + 1
    WHERE id = NEW.conversation_id;
  ELSE
    UPDATE public.conversations
    SET 
      last_message = NEW.message_text,
      last_message_at = NEW.created_at,
      updated_at = NOW(),
      renter_unread = renter_unread + 1
    WHERE id = NEW.conversation_id;
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop trigger if it already exists (safety guard)
DROP TRIGGER IF EXISTS on_message_inserted ON public.messages;

CREATE TRIGGER on_message_inserted
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_message_sync();
