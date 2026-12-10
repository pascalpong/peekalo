import { apiRequest, newIdempotencyKey, SharingError } from './sharing-client';
import type { Conversation } from './social-client';

type SendMoment = { accountId: string; postId: string; recipientAccountId: string; signal: AbortSignal };
type Intent = { conversationKey: string; messageKey: string; sending: boolean };

/** Explicit owner reference sending only. Permission management is a separate action. */
export function createMomentConversationSend() {
  const pending = new Map<string, Intent>();
  return {
    async send({ accountId, postId, recipientAccountId, signal }: SendMoment): Promise<Conversation> {
      const active = () => { if (signal.aborted) throw new SharingError('The send was cancelled.', 'cancelled'); };
      active();
      if (!accountId || !postId || !recipientAccountId || accountId === recipientAccountId) throw new SharingError('Choose another account to send this moment.');
      const target = JSON.stringify([accountId, postId, recipientAccountId]);
      let intent = pending.get(target);
      if (!intent) {
        intent = { conversationKey: newIdempotencyKey(), messageKey: newIdempotencyKey(), sending: false };
        pending.set(target, intent);
      }
      if (intent.sending) throw new SharingError('This moment is already being sent.', 'busy');
      intent.sending = true;
      try {
        // Re-read this exact pair on retries, preserving current request state.
        const conversation = await apiRequest<Conversation>('/api/social/conversations', {
          body: { accountId: recipientAccountId, requestKey: intent.conversationKey }, signal, expectedAccountId: accountId,
        });
        active();
        if (!conversation.conversationId || conversation.peerAccountId !== recipientAccountId ||
          !['pending', 'accepted', 'declined'].includes(conversation.requestState)) throw new SharingError('The conversation was not confirmed. Retry the same send.');
        if (conversation.requestState === 'declined') throw new SharingError('This conversation is unavailable. The moment request remains in Shared with you.', 'unavailable');
        if (conversation.requestState === 'pending' && conversation.incoming) throw new SharingError('Accept the conversation in Chats before sending. Moment access remains separate.', 'request_pending');
        const message = await apiRequest<{ messageId: string; conversationId: string; authorAccountId: string; kind: string; postId: string | null }>(`/api/social/conversations/${conversation.conversationId}/messages`, {
          body: { postId, requestKey: intent.messageKey }, signal, expectedAccountId: accountId,
        });
        active();
        if (!message.messageId || message.conversationId !== conversation.conversationId || message.authorAccountId !== accountId || message.kind !== 'moment' || message.postId !== postId) {
          throw new SharingError('The conversation send was not confirmed. Retry the same send.');
        }
        pending.delete(target);
        return conversation;
      } finally { intent.sending = false; }
    },
  };
}
