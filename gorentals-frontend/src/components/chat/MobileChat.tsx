"use client";

import { useState, useRef, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { getConversation, getMessages, markConversationRead, type Conversation, type Message } from "@/services/messages";
import { useAuth } from "@/hooks/useAuth";
import { Send, ArrowLeft, ShieldCheck, Check, CheckCheck, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";

interface MobileChatProps {
  conversationId: string;
  currentUserId: string;
}

export function MobileChat({ conversationId, currentUserId }: MobileChatProps) {
  const router = useRouter();
  const { token } = useAuth();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom helper
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // Initial load
  useEffect(() => {
    async function loadChat() {
      try {
        const [convData, msgData] = await Promise.all([
          getConversation(conversationId),
          getMessages(conversationId),
        ]);
        setConversation(convData);
        setMessages(msgData);
        setIsLoading(false);
        // Scroll down
        setTimeout(scrollToBottom, 50);
      } catch (err) {
        console.error("[MobileChat] Failed to load conversation details:", err);
        setIsLoading(false);
      }
    }
    loadChat();
  }, [conversationId]);

  // Real-time message subscription
  useEffect(() => {
    if (isLoading) return;

    markConversationRead(conversationId);

    // Supabase flow
    const channel = supabase
      .channel(`chat:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        async (payload) => {
          const newMsg = payload.new;
          if (newMsg.sender_id === currentUserId) return; // Ignore our own message (optimistic update handled it)

          // Fetch sender details
          const { data: senderData } = await supabase
            .from("users")
            .select("full_name, email")
            .eq("id", newMsg.sender_id)
            .single();

          const messageObj: Message = {
            id: String(newMsg.id),
            tempId: newMsg.temp_id ? String(newMsg.temp_id) : null,
            conversationId: String(newMsg.conversation_id),
            senderId: String(newMsg.sender_id),
            senderName: senderData?.full_name || "User",
            senderEmail: senderData?.email || "",
            messageText: newMsg.message_text || "",
            messageType: (newMsg.message_type || "TEXT") as "TEXT" | "IMAGE" | "SYSTEM",
            status: (newMsg.status || "SENT") as "SENT" | "DELIVERED" | "READ",
            createdAt: newMsg.created_at,
          };

          setMessages((prev) => [...prev, messageObj]);
          setTimeout(scrollToBottom, 50);
          markConversationRead(conversationId);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId, currentUserId, isLoading, token]);

  // Optimistic Send message
  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || isSending) return;

    const text = newMessage.trim();
    setNewMessage("");
    setIsSending(true);

    const tempId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `temp-${Date.now()}`;
    const tempMsg: Message = {
      id: tempId,
      tempId: tempId,
      conversationId,
      senderId: currentUserId,
      senderName: "Me",
      senderEmail: "",
      messageText: text,
      messageType: "TEXT",
      status: "SENT",
      createdAt: new Date().toISOString(),
    };

    // Optimistically update list
    setMessages((prev) => [...prev, tempMsg]);
    setTimeout(scrollToBottom, 50);

    // Supabase flow
    try {
      const { error } = await supabase
        .from("messages")
        .insert({
          conversation_id: conversationId,
          sender_id: currentUserId,
          message_text: text,
          message_type: "TEXT",
          temp_id: tempId,
          status: "SENT",
        });

      if (error) throw error;

      // Update conversation last message
      const { error: convErr } = await supabase
        .from("conversations")
        .update({
          last_message: text,
          last_message_at: new Date().toISOString(),
        })
        .eq("id", conversationId);

      if (convErr) console.warn("[MobileChat] Failed to update last_message:", convErr);

      // Transition the message status from SENT to DELIVERED locally
      setMessages((prev) =>
        prev.map((m) => (m.tempId === tempId ? { ...m, status: "DELIVERED" } : m))
      );
    } catch (err) {
      console.error("[MobileChat] Failed to send message:", err);
      setMessages((prev) => prev.filter((m) => m.tempId !== tempId));
      alert("Failed to send message. Please try again.");
    } finally {
      setIsSending(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-[#fff8f6]">
        <Loader2 className="h-8 w-8 animate-spin text-[#9d4300]" />
        <span className="mt-4 text-sm font-semibold text-[#251913]/60">Loading your conversation...</span>
      </div>
    );
  }

  const partnerName = conversation?.renterId === currentUserId ? conversation?.ownerName : conversation?.renterName;

  return (
    <div className="flex h-screen flex-col bg-[#fff8f6] font-sans antialiased">
      {/* 1. Header (Stitch aesthetic, no borders, soft shadow) */}
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur-md px-4 py-3 flex items-center justify-between shadow-[0px_12px_32px_rgba(37,25,19,0.04)]">
        <div className="flex items-center gap-3">
          <button onClick={() => router.back()} className="p-1 rounded-full hover:bg-black/5 transition-colors">
            <ArrowLeft className="h-6 w-6 text-[#251913]" />
          </button>
          <div>
            <h1 className="text-base font-bold text-[#251913] leading-tight">{partnerName}</h1>
            <p className="text-xs text-[#251913]/60 font-medium">
              {conversation?.listingTitle}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 bg-emerald-50 text-emerald-700 px-2 py-1 rounded-full">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span className="text-[10px] font-bold tracking-wider uppercase">Secure Escrow</span>
        </div>
      </header>

      {/* 2. Message Feed */}
      <div 
        ref={feedRef}
        className="flex-1 overflow-y-auto px-4 py-6 space-y-4"
      >
        <div className="text-center mb-6">
          <span className="text-[10px] uppercase tracking-widest font-bold bg-[#251913]/5 text-[#251913]/50 px-2.5 py-1 rounded-full">
            Beginning of secure rental chat
          </span>
        </div>

        {messages.map((msg, index) => {
          const isMe = msg.senderId === currentUserId;
          const showAvatar = index === 0 || messages[index - 1].senderId !== msg.senderId;

          return (
            <div
              key={msg.id}
              className={cn("flex flex-col max-w-[80%]", isMe ? "ml-auto items-end" : "mr-auto items-start")}
            >
              {showAvatar && !isMe && (
                <span className="text-[10px] font-bold text-[#251913]/40 mb-1 px-1">
                  {msg.senderName}
                </span>
              )}

              <div
                className={cn(
                  "px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-sm font-medium",
                  isMe
                    ? "bg-[#9d4300] text-white rounded-tr-none shadow-[#9d4300]/10"
                    : "bg-white text-[#251913] rounded-tl-none"
                )}
              >
                <p>{msg.messageText}</p>
              </div>

              {/* Status and timestamp */}
              <div className="flex items-center gap-1 mt-1 px-1">
                <span className="text-[9px] text-[#251913]/40">
                  {new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
                {isMe && (
                  <span>
                    {msg.status === "READ" ? (
                      <CheckCheck className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Check className="h-3 w-3 text-gray-400" />
                    )}
                  </span>
                )}
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* 3. Input Footer (Stitch aesthetic, no borders, soft background change) */}
      <footer className="p-4 bg-white/95 backdrop-blur-md shadow-[0px_-12px_32px_rgba(37,25,19,0.04)] pb-safe">
        <form onSubmit={handleSend} className="flex gap-2 items-center bg-[#251913]/5 rounded-3xl p-1.5 pl-4">
          <input
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder="Type your message..."
            className="flex-1 bg-transparent border-0 outline-none text-[#251913] placeholder-[#251913]/40 text-sm py-2 font-medium"
          />
          <button
            type="submit"
            disabled={!newMessage.trim() || isSending}
            className="h-10 w-10 rounded-full bg-[#9d4300] text-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform disabled:opacity-50 disabled:scale-100"
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4.5 w-4.5" />
            )}
          </button>
        </form>
      </footer>
    </div>
  );
}
