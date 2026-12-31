// Shared plumbing for the Supabase-backed route handlers.
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export type RequestContext = {
  params: Record<string, string>;
  query: Record<string, string>;
  body: Row;
};

export type Handler = (ctx: RequestContext) => Promise<unknown>;

/** Mirrors the shape of an axios error so existing `error.response?.data?.message` code keeps working. */
export class ApiError extends Error {
  response: { status: number; data: { message: string } };

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.response = { status, data: { message } };
  }
}

export const unwrap = <T>(result: { data: T | null; error: PostgrestError | null }): T => {
  if (result.error) throw new ApiError(400, result.error.message);
  return result.data as T;
};

export const notFound = (what: string): never => {
  throw new ApiError(404, `${what} not found`);
};

export const requireUserId = async (): Promise<string> => {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new ApiError(401, 'Not authorized, no session');
  return id;
};

// --- signed-in profile (cached briefly: role checks happen on most requests) ---

const PROFILE_TTL_MS = 30_000;
let cachedProfile: { id: string; at: number; row: Row } | null = null;

supabase.auth.onAuthStateChange(() => {
  cachedProfile = null;
});

export const clearProfileCache = () => {
  cachedProfile = null;
};

export const getMe = async (): Promise<Row> => {
  const id = await requireUserId();
  if (cachedProfile && cachedProfile.id === id && Date.now() - cachedProfile.at < PROFILE_TTL_MS) {
    return cachedProfile.row;
  }
  const { data, error } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
  if (error) throw new ApiError(400, error.message);
  if (!data) throw new ApiError(401, 'Not authorized');
  if (!data.is_active) throw new ApiError(401, 'Account is deactivated');
  cachedProfile = { id, at: Date.now(), row: data };
  return data;
};

export const requireRole = async (...roles: string[]): Promise<Row> => {
  const me = await getMe();
  if (!roles.includes(me.role)) throw new ApiError(403, 'Not authorized for this route');
  return me;
};

export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const int = (v: unknown): number => Math.trunc(num(v));
