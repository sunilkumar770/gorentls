// src/lib/messages.ts
import { createServerSupabaseClient } from '@/lib/supabase-server';

export interface Conversation {
  id: string;
  listingId: string;
  listingTitle: string;
  ownerId: string;
  ownerName: string;
  renterId: string;
  renterName: string;
  lastMessage?: string;
  lastMessageAt?: string;
  ownerUnread: number;
  renterUnread: number;
  
  // Derived fields for UI
  participantName: string;
  participantAvatarUrl?: string;
  itemName: string;
  itemImageUrl?: string;
  unreadCount: number;
  bookingId?: string;
  itemId?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  content: string;
  sentAt: string;
  readAt?: string;
  tempId?: string;
  status?: string;
}

export async function getConversations(currentUserId: string): Promise<Conversation[]> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from('conversations')
      .select(`
        *,
        renter:users!renter_id(id, full_name, user_profiles(profile_picture)),
        owner:users!owner_id(id, full_name, user_profiles(profile_picture)),
        listing:listings!listing_id(id, title, images)
      `)
      .or(`renter_id.eq.${currentUserId},owner_id.eq.${currentUserId}`)
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('[lib/messages] Supabase error fetching conversations:', error);
      return [];
    }

    if (!data) return [];

    return data.map((c: any) => {
      const isOwner = c.owner_id === currentUserId;
      const renterData = Array.isArray(c.renter) ? c.renter[0] : c.renter;
      const ownerData = Array.isArray(c.owner) ? c.owner[0] : c.owner;
      const renterProfile = renterData ? (Array.isArray(renterData.user_profiles) ? renterData.user_profiles[0] : renterData.user_profiles) : null;
      const ownerProfile = ownerData ? (Array.isArray(ownerData.user_profiles) ? ownerData.user_profiles[0] : ownerData.user_profiles) : null;
      
      const participantName = isOwner ? renterData?.full_name : ownerData?.full_name;
      const participantAvatarUrl = isOwner ? renterProfile?.profile_picture : ownerProfile?.profile_picture;
      
      let listingImage = '';
      if (c.listing?.images) {
         try {
           const parsed = typeof c.listing.images === 'string' ? JSON.parse(c.listing.images) : c.listing.images;
           if (Array.isArray(parsed) && parsed.length > 0) listingImage = parsed[0];
         } catch(e) {}
      }

      return {
        id: c.id,
        listingId: c.listing_id,
        listingTitle: c.listing?.title || 'Unknown Listing',
        ownerId: c.owner_id,
        ownerName: c.owner?.full_name || 'Unknown Owner',
        renterId: c.renter_id,
        renterName: c.renter?.full_name || 'Unknown Renter',
        lastMessage: c.last_message,
        lastMessageAt: c.last_message_at,
        ownerUnread: c.owner_unread,
        renterUnread: c.renter_unread,
        participantName: participantName || 'Unknown User',
        participantAvatarUrl,
        itemName: c.listing?.title || 'Unknown Listing',
        itemImageUrl: listingImage,
        unreadCount: isOwner ? c.owner_unread : c.renter_unread,
        bookingId: c.booking_id,
        itemId: c.listing_id,
      };
    });
  } catch (err) { 
    console.error(`[lib/messages] Error fetching conversations:`, err);
    return []; 
  }
}

export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from('messages')
      .select(`
        *,
        sender:users!sender_id(id, full_name)
      `)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .limit(50);

    if (error) {
      console.error('[lib/messages] Supabase error fetching messages:', error);
      return [];
    }
    
    if (!data) return [];

    return data.map((m: any) => ({
      id: m.id,
      conversationId: m.conversation_id,
      senderId: m.sender_id,
      senderName: m.sender?.full_name || 'Unknown User',
      content: m.message_text,
      sentAt: m.created_at,
      status: m.status,
      tempId: m.temp_id,
    }));
  } catch (err) { 
    console.error(`[lib/messages] Error fetching messages for ${conversationId}:`, err);
    return []; 
  }
}

export async function getConversation(conversationId: string, currentUserId: string): Promise<Conversation | null> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from('conversations')
      .select(`
        *,
        renter:users!renter_id(id, full_name, user_profiles(profile_picture)),
        owner:users!owner_id(id, full_name, user_profiles(profile_picture)),
        listing:listings!listing_id(id, title, images)
      `)
      .eq('id', conversationId)
      .single();

    if (error) {
      if (error.code !== 'PGRST116') {
        console.error('[lib/messages] Supabase error fetching conversation:', error);
      }
      return null;
    }

    if (!data) return null;

    const c = data;
    const isOwner = c.owner_id === currentUserId;
    const renterData = Array.isArray(c.renter) ? c.renter[0] : c.renter;
    const ownerData = Array.isArray(c.owner) ? c.owner[0] : c.owner;
    const renterProfile = renterData ? (Array.isArray(renterData.user_profiles) ? renterData.user_profiles[0] : renterData.user_profiles) : null;
    const ownerProfile = ownerData ? (Array.isArray(ownerData.user_profiles) ? ownerData.user_profiles[0] : ownerData.user_profiles) : null;
    
    const participantName = isOwner ? renterData?.full_name : ownerData?.full_name;
    const participantAvatarUrl = isOwner ? renterProfile?.profile_picture : ownerProfile?.profile_picture;
    
    let listingImage = '';
    if (c.listing?.images) {
       try {
         const parsed = typeof c.listing.images === 'string' ? JSON.parse(c.listing.images) : c.listing.images;
         if (Array.isArray(parsed) && parsed.length > 0) listingImage = parsed[0];
       } catch(e) {}
    }

    return {
      id: c.id,
      listingId: c.listing_id,
      listingTitle: c.listing?.title || 'Unknown Listing',
      ownerId: c.owner_id,
      ownerName: c.owner?.full_name || 'Unknown Owner',
      renterId: c.renter_id,
      renterName: c.renter?.full_name || 'Unknown Renter',
      lastMessage: c.last_message,
      lastMessageAt: c.last_message_at,
      ownerUnread: c.owner_unread,
      renterUnread: c.renter_unread,
      participantName: participantName || 'Unknown User',
      participantAvatarUrl,
      itemName: c.listing?.title || 'Unknown Listing',
      itemImageUrl: listingImage,
      unreadCount: isOwner ? c.owner_unread : c.renter_unread,
      bookingId: c.booking_id,
      itemId: c.listing_id,
    };
  } catch (err) { 
    console.error(`[lib/messages] Error fetching conversation ${conversationId}:`, err);
    return null; 
  }
}

