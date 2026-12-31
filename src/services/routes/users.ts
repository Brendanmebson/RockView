// Profile, user administration and position-change requests.
import { supabase } from '../../lib/supabase';
import { ApiError, Handler, Row, clearProfileCache, getMe, notFound, requireRole, requireUserId, unwrap } from './core';
import { PROFILE_SELECT, mapPositionRequest, mapUser } from './mappers';

const fetchProfile = async (id: string) => {
  const row = unwrap(await supabase.from('profiles').select(PROFILE_SELECT).eq('id', id).maybeSingle()) as Row | null;
  if (!row) return notFound('User');
  return mapUser(row);
};

export const getProfile: Handler = async () => fetchProfile(await requireUserId());

export const updateProfile: Handler = async ({ body }) => {
  const id = await requireUserId();
  const changes: Row = {};
  if (body.name) changes.name = body.name;
  if (body.phone) changes.phone = body.phone;
  if (Object.keys(changes).length) {
    unwrap(await supabase.from('profiles').update(changes).eq('id', id));
    clearProfileCache();
  }
  return fetchProfile(id);
};

export const changePassword: Handler = async ({ body }) => {
  const me = await getMe();
  const { currentPassword, newPassword } = body;
  if (!currentPassword || !newPassword) throw new ApiError(400, 'Please provide current and new password');
  if (newPassword.length < 6) throw new ApiError(400, 'New password must be at least 6 characters long');

  // Supabase does not verify the old password on update, so re-authenticate first.
  const check = await supabase.auth.signInWithPassword({ email: me.email, password: currentPassword });
  if (check.error) throw new ApiError(400, 'Current password is incorrect');

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw new ApiError(400, error.message);
  return { message: 'Password changed successfully' };
};

export const deleteAccount: Handler = async () => {
  await getMe();
  unwrap(await supabase.rpc('delete_my_account'));
  await supabase.auth.signOut();
  return { message: 'Account deleted successfully' };
};

// ---- admin: users ----

export const listUsers: Handler = async () => {
  await requireRole('admin');
  const rows = unwrap(
    await supabase.from('profiles').select(PROFILE_SELECT).order('created_at', { ascending: false })
  ) as Row[];
  return rows.map(mapUser);
};

export const userStats: Handler = async () => unwrap(await supabase.rpc('user_stats'));

export const updateUserRole: Handler = async ({ params, body }) => {
  await requireRole('admin');
  unwrap(
    await supabase.rpc('admin_update_user_role', {
      p_id: params.id,
      p_role: body.role,
      p_target: body.targetId || null,
      p_phone: body.phone ?? null,
    })
  );
  return fetchProfile(params.id);
};

export const deleteUser: Handler = async ({ params }) => {
  await requireRole('admin');
  unwrap(await supabase.rpc('admin_delete_user', { p_id: params.id }));
  return { message: 'User deleted successfully' };
};

// ---- position change requests ----

const REQUEST_SELECT = `*,
  user:profiles!position_change_requests_user_id_fkey(id,name,email,role),
  reviewer:profiles!position_change_requests_reviewed_by_fkey(id,name,email,role)`;

export const submitPositionChangeRequest: Handler = async ({ body }) => {
  const me = await getMe();
  if (!body.newRole || !body.targetId) throw new ApiError(400, 'New role and target ID are required');

  const { count } = await supabase
    .from('position_change_requests')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', me.id)
    .eq('status', 'pending');
  if (count) throw new ApiError(400, 'You already have a pending position change request');

  const available = unwrap(await supabase.rpc('position_available', { p_role: body.newRole, p_target: body.targetId }));
  if (!available) throw new ApiError(400, 'This position is not available');

  const row = unwrap(
    await supabase
      .from('position_change_requests')
      .insert({ user_id: me.id, previous_role: me.role, new_role: body.newRole, target_id: body.targetId })
      .select(REQUEST_SELECT)
      .single()
  ) as Row;
  return { message: 'Position change request submitted successfully', request: mapPositionRequest(row) };
};

export const listPositionChangeRequests: Handler = async () => {
  await requireRole('admin');
  const rows = unwrap(
    await supabase.from('position_change_requests').select(REQUEST_SELECT).order('created_at', { ascending: false })
  ) as Row[];
  return rows.map(mapPositionRequest);
};

export const approvePositionChangeRequest: Handler = async ({ params }) => {
  await requireRole('admin');
  unwrap(await supabase.rpc('approve_position_request', { p_id: params.id }));
  return { message: 'Position change request approved successfully' };
};

export const rejectPositionChangeRequest: Handler = async ({ params, body }) => {
  await requireRole('admin');
  unwrap(await supabase.rpc('reject_position_request', { p_id: params.id, p_reason: body.rejectionReason ?? null }));
  return { message: 'Position change request rejected successfully' };
};
