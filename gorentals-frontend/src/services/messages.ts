// src/services/messages.ts
// REST abstraction for conversations and messages using either Supabase or Spring Boot API.

import { supabase } from '@/lib/supabase';
const MAX_MESSAGE_LENGTH = 2000;

export function sanitizeMessage(text: string): string {
  if (!text || typeof text !== 'string') throw new Error('Invalid message');
  if (text.trim().length === 0) throw new Error('Message cannot be empty');
  if (text.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message too long (max ${MAX_MESSAGE_LENGTH} chars)`);
  }
  // Lightweight secure HTML escaper to avoid external ESM modules package loading crashes in Vercel
  return text
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}
// ── Types ───────────────────────────────────────────────────────────────────

export interface Conversation {
  id:            string;
  listingId:     string;
  listingTitle:  string;
  ownerId:       string;
  ownerName:     string;
  ownerEmail:    string;
  renterId:      string;
  renterName:    string;
  renterEmail:   string;
  lastMessage:   string | null;
  lastMessageAt: string | null;  // ISO-8601
  ownerUnread:   number;
  renterUnread:  number;
  createdAt:     string;
}

export interface Message {
  id:             string;
  tempId:         string | null;
  conversationId: string;
  senderId:       string;
  senderName:     string;
  senderEmail:    string;
  messageText:    string;
  messageType:    'TEXT' | 'IMAGE' | 'SYSTEM';
  status:         'SENT' | 'DELIVERED' | 'READ';
  createdAt:      string;  // ISO-8601
}

function mapConversationResponse(data: any): Conversation {
  const listingData = data.listings;
  const ownerData = data.owner;
  const renterData = data.renter;

  return {
    id: String(data.id),
    listingId: String(data.listing_id || data.listingId),
    listingTitle: listingData?.title || data.listingTitle || 'Unknown Listing',
    ownerId: String(data.owner_id || data.ownerId),
    ownerName: ownerData?.full_name || data.ownerName || 'Owner',
    ownerEmail: ownerData?.email || data.ownerEmail || '',
    renterId: String(data.renter_id || data.renterId),
    renterName: renterData?.full_name || data.renterName || 'Renter',
    renterEmail: renterData?.email || data.renterEmail || '',
    lastMessage: data.last_message || data.lastMessage,
    lastMessageAt: data.last_message_at || data.lastMessageAt,
    ownerUnread: Number(data.owner_unread || data.ownerUnread) || 0,
    renterUnread: Number(data.renter_unread || data.renterUnread) || 0,
    createdAt: data.created_at || data.createdAt,
  };
}

function mapMessageResponse(m: any): Message {
  return {
    id: String(m.id),
    tempId: m.temp_id || m.tempId ? String(m.temp_id || m.tempId) : null,
    conversationId: String(m.conversation_id || m.conversationId),
    senderId: String(m.sender_id || m.senderId),
    senderName: m.sender?.full_name || m.senderName || 'User',
    senderEmail: m.sender?.email || m.senderEmail || '',
    messageText: m.message_text || m.messageText || '',
    messageType: (m.message_type || m.messageType || 'TEXT') as 'TEXT' | 'IMAGE' | 'SYSTEM',
    status: (m.status || 'SENT') as 'SENT' | 'DELIVERED' | 'READ',
    createdAt: m.created_at || m.createdAt,
  };
}

// ── API functions ─────────────────────────────────────────────────────────────

// GET /api/conversations → sorted newest first
export async function getConversations(): Promise<Conversation[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('conversations')
    .select(`
      *,
      listings (title, images),
      renter:users!conversations_renter_id_fkey (id, full_name, email),
      owner:users!conversations_owner_id_fkey (id, full_name, email)
    `)
    .or(`renter_id.eq.${user.id},owner_id.eq.${user.id}`);

  if (error) {
    console.error('[messages] getConversations failed:', error);
    return [];
  }

  const list = (data || []).map(mapConversationResponse);
  return list.sort((a, b) =>
    new Date(b.lastMessageAt ?? 0).getTime() - new Date(a.lastMessageAt ?? 0).getTime()
  );
}

// GET /api/conversations/{id}
export async function getConversation(id: string): Promise<Conversation> {
  const { data, error } = await supabase
    .from('conversations')
    .select(`
      *,
      listings (title, images),
      renter:users!conversations_renter_id_fkey (id, full_name, email),
      owner:users!conversations_owner_id_fkey (id, full_name, email)
    `)
    .eq('id', id)
    .single();

  if (error) throw error;
  return mapConversationResponse(data);
}

// GET /api/conversations/{id}/messages
export async function getMessages(conversationId: string): Promise<Message[]> {
  const { data, error } = await supabase
    .from('messages')
    .select(`
      *,
      sender:users!messages_sender_id_fkey (id, full_name, email)
    `)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });

  if (error) {
    console.error('[messages] getMessages failed:', error);
    return [];
  }

  return (data || []).map(mapMessageResponse);
}

// POST /api/conversations
export async function startConversation(
  listingId: string,
  initialMessage: string,
  renterId?: string
): Promise<Conversation> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const actualRenterId = renterId || user.id;
  const cleanMessage = sanitizeMessage(initialMessage);

  // 1. Get owner_id from listing
  const { data: listing, error: lErr } = await supabase
    .from('listings')
    .select('owner_id')
    .eq('id', listingId)
    .single();

  if (lErr) throw lErr;
  if (!listing) throw new Error('Listing not found');

  if (listing.owner_id === actualRenterId) {
    throw new Error('Cannot start a conversation with yourself.');
  }

  // 2. Insert or get conversation
  const { data: existing, error: eErr } = await supabase
    .from('conversations')
    .select('id')
    .eq('listing_id', listingId)
    .eq('renter_id', actualRenterId)
    .maybeSingle();

  let conversationId = existing?.id;

  if (!conversationId) {
    const { data: newConv, error: cErr } = await supabase
      .from('conversations')
      .insert({
        listing_id: listingId,
        renter_id: actualRenterId,
        owner_id: listing.owner_id,
        last_message: cleanMessage,
        last_message_at: new Date().toISOString(),
        renter_unread: 0,
        owner_unread: 1,
      })
      .select('id')
      .single();

    if (cErr) throw cErr;
    conversationId = newConv.id;
  } else {
    // Update existing conversation
    const isRenter = actualRenterId === user.id;
    const updates: Record<string, any> = {
      last_message: cleanMessage,
      last_message_at: new Date().toISOString(),
    };
    
    // We increment unread count for the other participant
    if (isRenter) {
      const { data: current } = await supabase
        .from('conversations')
        .select('owner_unread')
        .eq('id', conversationId)
        .single();
      updates.owner_unread = (current?.owner_unread || 0) + 1;
    } else {
      const { data: current } = await supabase
        .from('conversations')
        .select('renter_unread')
        .eq('id', conversationId)
        .single();
      updates.renter_unread = (current?.renter_unread || 0) + 1;
    }

    const { error: uErr } = await supabase
      .from('conversations')
      .update(updates)
      .eq('id', conversationId);
    if (uErr) throw uErr;
  }

  // 3. Send initial message
  const { error: mErr } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: user.id,
      message_text: cleanMessage,
      message_type: 'TEXT',
      status: 'SENT',
    });

  if (mErr) throw mErr;

  return getConversation(conversationId);
}

export async function getOrCreateConversation(
  listingId: string,
  renterId?: string
): Promise<Conversation> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const actualRenterId = renterId || user.id;

  // 1. Get owner_id from listing
  const { data: listing, error: lErr } = await supabase
    .from('listings')
    .select('owner_id')
    .eq('id', listingId)
    .single();

  if (lErr) throw lErr;
  if (!listing) throw new Error('Listing not found');

  if (listing.owner_id === actualRenterId) {
    throw new Error('Cannot start a conversation with yourself.');
  }

  // 2. Insert or get conversation
  const { data: existing, error: eErr } = await supabase
    .from('conversations')
    .select('id')
    .eq('listing_id', listingId)
    .eq('renter_id', actualRenterId)
    .maybeSingle();

  let conversationId = existing?.id;

  if (!conversationId) {
    const { data: newConv, error: cErr } = await supabase
      .from('conversations')
      .insert({
        listing_id: listingId,
        renter_id: actualRenterId,
        owner_id: listing.owner_id,
        last_message: null,
        last_message_at: null,
        renter_unread: 0,
        owner_unread: 0,
      })
      .select('id')
      .single();

    if (cErr) throw cErr;
    conversationId = newConv.id;
  }

  return getConversation(conversationId);
}


// PATCH /api/conversations/{id}/read
export async function markConversationRead(conversationId: string): Promise<void> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    // Fetch conversation to see if user is owner or renter
    const { data: conv, error: fErr } = await supabase
      .from('conversations')
      .select('renter_id, owner_id')
      .eq('id', conversationId)
      .single();

    if (fErr || !conv) return;

    const updates: Record<string, unknown> = {};
    if (conv.renter_id === user.id) {
      updates.renter_unread = 0;
    } else if (conv.owner_id === user.id) {
      updates.owner_unread = 0;
    }

    if (Object.keys(updates).length > 0) {
      await supabase
        .from('conversations')
        .update(updates)
        .eq('id', conversationId);
    }

    // Mark messages not sent by us as READ
    await supabase
      .from('messages')
      .update({ status: 'READ' })
      .eq('conversation_id', conversationId)
      .neq('sender_id', user.id);
  } catch (err: any) {
    console.warn('[messages] markConversationRead non-critical failure:', err?.message);
  }
}
