// Notifications and chat messages.
import { supabase } from '../../lib/supabase';
import { ApiError, Handler, Row, int, notFound, requireUserId, unwrap } from './core';
import { mapMessage, mapNotification } from './mappers';

const SENDER = 'sender_profile:profiles!notifications_sender_fkey(id,name,email,role)';

export const getNotifications: Handler = async ({ query }) => {
  const me = await requireUserId();
  const page = Math.max(1, int(query.page) || 1);
  const limit = Math.max(1, int(query.limit) || 20);

  let q = supabase
    .from('notifications')
    .select(`*,${SENDER}`, { count: 'exact' })
    .eq('recipient', me)
    .order('created_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1);
  if (query.unreadOnly === 'true') q = q.eq('read', false);

  const { data, error, count } = await q;
  if (error) throw new ApiError(400, error.message);

  const unread = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient', me)
    .eq('read', false);

  return {
    notifications: (data as Row[]).map(mapNotification),
    totalPages: Math.ceil((count ?? 0) / limit),
    currentPage: page,
    total: count ?? 0,
    unreadCount: unread.count ?? 0,
  };
};

export const getNotificationUnreadCount: Handler = async () => {
  const me = await requireUserId();
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient', me)
    .eq('read', false);
  if (error) throw new ApiError(400, error.message);
  return { count: count ?? 0 };
};

export const markNotificationRead: Handler = async ({ params }) => {
  const me = await requireUserId();
  const { data, error } = await supabase
    .from('notifications')
    .update({ read: true })
    .eq('id', params.id)
    .eq('recipient', me)
    .select()
    .maybeSingle();
  if (error) throw new ApiError(400, error.message);
  if (!data) return notFound('Notification');
  return mapNotification(data);
};

export const markAllNotificationsRead: Handler = async () => {
  const me = await requireUserId();
  unwrap(await supabase.from('notifications').update({ read: true }).eq('recipient', me).eq('read', false));
  return { message: 'All notifications marked as read' };
};

// ---------------- messages ----------------

const FROM = 'sender:profiles!messages_from_user_fkey(id,name,email,role)';
const TO = 'recipient:profiles!messages_to_user_fkey(id,name,email,role)';

export const getAvailableUsers: Handler = async () => {
  const me = await requireUserId();
  const rows = unwrap(
    await supabase
      .from('profiles')
      .select('id,name,email,role,phone')
      .neq('id', me)
      .eq('is_active', true)
      .order('name')
  ) as Row[];
  return rows.map((u) => ({ _id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone }));
};

export const getConversations: Handler = async () => {
  await requireUserId();
  return unwrap(await supabase.rpc('get_conversations'));
};

export const getConversationMessages: Handler = async ({ params, query }) => {
  const me = await requireUserId();
  const page = Math.max(1, int(query.page) || 1);
  const limit = Math.max(1, int(query.limit) || 50);
  const other = params.userId;

  const messages = unwrap(
    await supabase
      .from('messages')
      .select(`*,${FROM},${TO}`)
      .or(`and(from_user.eq.${me},to_user.eq.${other}),and(from_user.eq.${other},to_user.eq.${me})`)
      .order('created_at', { ascending: true })
      .range((page - 1) * limit, page * limit - 1)
  ) as Row[];
  const user = unwrap(await supabase.from('profiles').select('id,name,email,role').eq('id', other).maybeSingle()) as Row | null;

  return {
    user: user ? { _id: user.id, name: user.name, email: user.email, role: user.role } : null,
    messages: messages.map(mapMessage),
    total: messages.length,
  };
};

export const sendMessage: Handler = async ({ body }) => {
  const me = await requireUserId();
  const type = body.type || 'chat';
  const row = unwrap(
    await supabase
      .from('messages')
      .insert({
        from_user: me,
        to_user: body.to,
        subject: type === 'chat' ? 'Chat Message' : body.subject,
        content: body.content,
        priority: body.priority || 'normal',
        category: body.category || 'general',
        message_type: type,
      })
      .select(`*,${FROM},${TO}`)
      .single()
  ) as Row;
  return mapMessage(row);
};

export const getMessageUnreadCount: Handler = async () => {
  const me = await requireUserId();
  const { count, error } = await supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('to_user', me)
    .eq('is_read', false);
  if (error) throw new ApiError(400, error.message);
  return { count: count ?? 0 };
};

export const markMessagesRead: Handler = async ({ body }) => {
  await requireUserId();
  unwrap(
    await supabase.rpc('mark_messages_read', {
      p_from: body.userId ?? null,
      p_ids: body.messageIds?.length ? body.messageIds : null,
    })
  );
  return { message: 'Messages marked as read' };
};

export const deleteMessage: Handler = async ({ params }) => {
  await requireUserId();
  const { data, error } = await supabase.from('messages').delete().eq('id', params.id).select('id');
  if (error) throw new ApiError(400, error.message);
  if (!data?.length) return notFound('Message');
  return { message: 'Message deleted successfully' };
};
