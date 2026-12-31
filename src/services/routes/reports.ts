import { supabase } from '../../lib/supabase';
import { ApiError, Handler, Row, getMe, int, notFound, num, requireRole, unwrap } from './core';
import { REPORT_SELECT, mapReport } from './mappers';

type ReportFilters = {
  status?: string;
  week?: string;
  startDate?: string;
  endDate?: string;
  cithCentreId?: string;
  areaSupervisorId?: string;
  districtId?: string;
  eventType?: string;
};

const validDate = (v?: string) => (v && !Number.isNaN(new Date(v).getTime()) ? new Date(v).toISOString() : undefined);

/** Centre ids restricted by an area and/or district filter; null means "no restriction". */
const centreIdsFor = async ({ areaSupervisorId, districtId }: ReportFilters): Promise<string[] | null> => {
  if (!areaSupervisorId && !districtId) return null;
  let areaIds: string[];
  if (areaSupervisorId) {
    areaIds = [areaSupervisorId];
  } else {
    const areas = unwrap(await supabase.from('area_supervisors').select('id').eq('district_id', districtId)) as Row[];
    areaIds = areas.map((a) => a.id);
  }
  const centres = unwrap(await supabase.from('cith_centres').select('id').in('area_supervisor_id', areaIds)) as Row[];
  return centres.map((c) => c.id);
};

// Row level security already limits results to what the signed-in role may see.
// Returned inside an object because a Postgrest builder is thenable and would be awaited if returned directly.
export const buildReportQuery = async (filters: ReportFilters, withCount = false) => {
  let q = supabase
    .from('weekly_reports')
    .select(REPORT_SELECT, withCount ? { count: 'exact' } : undefined)
    .order('week', { ascending: false })
    .order('created_at', { ascending: false });

  if (filters.status) q = q.eq('status', filters.status);
  if (filters.eventType) q = q.eq('event_type', filters.eventType);
  if (filters.cithCentreId) q = q.eq('cith_centre_id', filters.cithCentreId);

  const week = validDate(filters.week);
  if (week) q = q.eq('week', week);

  const start = validDate(filters.startDate);
  const end = validDate(filters.endDate);
  if (start && end) q = q.gte('week', start).lte('week', end);

  const centreIds = await centreIdsFor(filters);
  if (centreIds) q = q.in('cith_centre_id', centreIds);
  return { query: q };
};

export const getReports: Handler = async ({ query }) => {
  await getMe();
  const page = Math.max(1, int(query.page) || 1);
  const limit = Math.max(1, int(query.limit) || 10);
  const { query: q } = await buildReportQuery(query, true);
  const { data, error, count } = await q.range((page - 1) * limit, page * limit - 1);
  if (error) throw new ApiError(400, error.message);
  const total = count ?? 0;
  return {
    reports: (data as Row[]).map(mapReport),
    totalPages: Math.ceil(total / limit),
    currentPage: page,
    total,
  };
};

export const getRecentReports: Handler = async ({ query }) => {
  await getMe();
  const limit = int(query.limit) || 5;
  const data = unwrap(
    await supabase.from('weekly_reports').select(REPORT_SELECT).order('created_at', { ascending: false }).limit(limit)
  ) as Row[];
  return data.map(mapReport);
};

export const getReportSummary: Handler = async ({ query }) => {
  await getMe();
  return unwrap(
    await supabase.rpc('report_summary', { p_start: validDate(query.startDate) ?? null, p_end: validDate(query.endDate) ?? null })
  );
};

export const getReportStats: Handler = async () => {
  await getMe();
  return unwrap(await supabase.rpc('report_stats'));
};

const fetchReport = async (id: string): Promise<Row> => {
  const row = unwrap(await supabase.from('weekly_reports').select(REPORT_SELECT).eq('id', id).maybeSingle()) as Row | null;
  if (!row) return notFound('Report');
  return row;
};

export const getReportById: Handler = async ({ params }) => {
  await getMe();
  return mapReport(await fetchReport(params.id)); // RLS hides reports the user may not view
};

export const getReportForEdit: Handler = async ({ params }) => {
  const me = await getMe();
  const report = await fetchReport(params.id);
  if (me.role === 'cith_centre') {
    if (report.submitted_by !== me.id) throw new ApiError(403, 'You can only edit your own reports');
    if (report.status !== 'pending' && report.status !== 'rejected') {
      throw new ApiError(403, 'You can only edit pending or rejected reports');
    }
  } else if (me.role !== 'admin') {
    throw new ApiError(403, 'Not authorized to edit this report');
  }
  return mapReport(report);
};

const readData = (body: Row) => {
  const d: Row = body.data ?? {};
  return {
    male: int(d.male),
    female: int(d.female),
    children: int(d.children),
    offerings: num(d.offerings),
    number_of_testimonies: int(d.numberOfTestimonies),
    number_of_first_timers: int(d.numberOfFirstTimers),
    first_timers_followed_up: int(d.firstTimersFollowedUp),
    first_timers_converted_to_cith: int(d.firstTimersConvertedToCITH),
    mode_of_meeting: d.modeOfMeeting || 'physical',
    remarks: d.remarks || '',
  };
};

export const submitReport: Handler = async ({ body }) => {
  const me = await requireRole('cith_centre');
  if (!me.cith_centre_id) throw new ApiError(400, 'User not associated with any CITH centre');

  const weekStart = new Date(body.week);
  weekStart.setHours(0, 0, 0, 0);
  const eventType = body.eventType || 'regular_service';

  const { data, error } = await supabase
    .from('weekly_reports')
    .insert({
      cith_centre_id: me.cith_centre_id,
      week: weekStart.toISOString(),
      event_type: eventType,
      event_description: body.eventDescription || '',
      ...readData(body),
    })
    .select(REPORT_SELECT)
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new ApiError(400, `Report for this week and event type (${eventType}) already exists`);
    }
    throw new ApiError(400, error.message);
  }
  return mapReport(data as Row);
};

const rpcParams = (body: Row) => {
  const d = readData(body);
  return {
    p_male: d.male,
    p_female: d.female,
    p_children: d.children,
    p_offerings: d.offerings,
    p_testimonies: d.number_of_testimonies,
    p_first_timers: d.number_of_first_timers,
    p_followed_up: d.first_timers_followed_up,
    p_converted: d.first_timers_converted_to_cith,
    p_mode: d.mode_of_meeting,
    p_remarks: d.remarks,
  };
};

export const updateReport: Handler = async ({ params, body }) => {
  await getMe();
  unwrap(
    await supabase.rpc('update_own_report', {
      p_id: params.id,
      p_event_type: body.eventType || 'regular_service',
      p_event_description: body.eventDescription || '',
      ...rpcParams(body),
    })
  );
  return mapReport(await fetchReport(params.id));
};

export const deleteReport: Handler = async ({ params }) => {
  const me = await getMe();
  const report = await fetchReport(params.id);
  if (me.role === 'cith_centre') {
    if (report.submitted_by !== me.id) throw new ApiError(403, 'You can only delete your own reports');
    if (report.status !== 'pending' && report.status !== 'rejected') {
      throw new ApiError(400, 'You can only delete pending or rejected reports');
    }
  } else if (me.role !== 'admin') {
    throw new ApiError(403, 'Not authorized to delete reports');
  }
  const { data, error } = await supabase.from('weekly_reports').delete().eq('id', params.id).select('id');
  if (error) throw new ApiError(400, error.message);
  if (!data?.length) throw new ApiError(403, 'Not authorized to delete this report');
  return { message: 'Report deleted successfully' };
};

export const approveReport: Handler = async ({ params, body }) => {
  await getMe();
  unwrap(await supabase.rpc('approve_report', { p_id: params.id, p_level: body.approvalLevel ?? null }));
  return mapReport(await fetchReport(params.id));
};

export const rejectReport: Handler = async ({ params, body }) => {
  await getMe();
  unwrap(await supabase.rpc('reject_report', { p_id: params.id, p_reason: body.reason ?? '' }));
  return mapReport(await fetchReport(params.id));
};

export const adminComprehensiveEdit: Handler = async ({ params, body }) => {
  await requireRole('admin');
  const hasData = !!body.data;
  const blank = {
    p_male: null, p_female: null, p_children: null, p_offerings: null, p_testimonies: null,
    p_first_timers: null, p_followed_up: null, p_converted: null, p_mode: null, p_remarks: null,
  };
  unwrap(
    await supabase.rpc('admin_edit_report', {
      p_id: params.id,
      p_event_type: body.eventType ?? null,
      p_event_description: body.eventDescription ?? null,
      ...(hasData ? rpcParams(body) : blank),
      p_target_level: body.targetApprovalLevel ?? null,
      p_reset_approvals: !!body.resetApprovals,
    })
  );
  return mapReport(await fetchReport(params.id));
};
