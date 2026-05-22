const fs = require('fs');

let hookCode = `// src/hooks/useWebSocketChat.ts
'use client'

import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import type { ChatMessage } from '@/lib/messages'

interface WebSocketChatOptions {
  conversationId: string
  userId: string
  token: string
  onMessage: (msg: ChatMessage) => void
  onTyping?: (isTyping: boolean) => void
}

type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error'

export function useWebSocketChat({
  conversationId,
  userId,
  token,
  onMessage,
  onTyping,
}: WebSocketChatOptions) {
  const [status, setStatus] = useState<ConnectionStatus>('connecting')

  useEffect(() => {
    setStatus('connected')

    const channel = supabase
      .channel(\`chat-ws:\${conversationId}\`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: \`conversation_id=eq.\${conversationId}\`,
        },
        async (payload) => {
          const newMsg = payload.new
          if (newMsg.sender_id === userId) return // Ignore own message

          const { data: senderData } = await supabase
            .from('users')
            .select('full_name')
            .eq('id', newMsg.sender_id)
            .single()

          const chatMsg: ChatMessage = {
            id: String(newMsg.id),
            conversationId: String(newMsg.conversation_id),
            senderId: String(newMsg.sender_id),
            senderName: senderData?.full_name || 'User',
            content: newMsg.message_text || '',
            sentAt: newMsg.created_at,
            tempId: newMsg.temp_id || undefined,
          }
          onMessage(chatMsg)
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [conversationId, userId, token, onMessage])

  const sendMessage = useCallback(async (content: string, tempId?: string) => {
    const actualTempId = tempId || \`temp-\${Date.now()}\`
    try {
      const { error: msgErr } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: userId,
          message_text: content,
          temp_id: actualTempId,
          status: 'SENT'
        })

      if (msgErr) throw msgErr

      const { error: convErr } = await supabase
        .from('conversations')
        .update({
          last_message: content,
          last_message_at: new Date().toISOString()
        })
        .eq('id', conversationId)

      if (convErr) console.warn('[useWebSocketChat] Failed to update last_message:', convErr)
    } catch (err) {
      console.error('[useWebSocketChat] Failed to send message:', err)
    }
  }, [conversationId, userId])

  const sendTyping = useCallback((isTyping: boolean) => {
    if (process.env.NODE_ENV === 'development') {
      console.log(\`[useWebSocketChat] Typing: \${isTyping} for \${conversationId}\`)
    }
  }, [conversationId])

  return { sendMessage, sendTyping, status }
}
`;

fs.writeFileSync('src/hooks/useWebSocketChat.ts', hookCode);

let authCtx = fs.readFileSync('src/context/AuthContext.tsx', 'utf8');
authCtx = authCtx.replace(/import websocketService from '@\/services\/websocketService';\n/, '');
authCtx = authCtx.replace(/websocketService\.setToken[^\n]*\n/g, '');
authCtx = authCtx.replace(/websocketService\.disconnectPermanently[^\n]*\n/g, '');
authCtx = authCtx.replace(/useEffect\(\(\) => \{\n\s*const handleWsAuthFailure[\s\S]*?\}, \[\]\);\n/, '');
fs.writeFileSync('src/context/AuthContext.tsx', authCtx);

let mobileChat = fs.readFileSync('src/components/chat/MobileChat.tsx', 'utf8');
mobileChat = mobileChat.replace(/import websocketService from '@\/services\/websocketService';\n/, '');
mobileChat = mobileChat.replace(/websocketService\.markAsRead/g, '// removed ws service call');
fs.writeFileSync('src/components/chat/MobileChat.tsx', mobileChat);

if (fs.existsSync('src/services/websocketService.ts')) {
  fs.unlinkSync('src/services/websocketService.ts');
}
console.log('Cleaned up websocket usages.');
