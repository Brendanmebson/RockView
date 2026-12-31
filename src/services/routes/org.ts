// Districts, area supervisors, zonal supervisors, CITH centres + public registration lookups.
import { supabase } from '../../lib/supabase';
import { ApiError, Handler, Row, getMe, notFound, requireRole, unwrap } from './core';
import {
  Assignments,
  loadAssignments,
  mapArea,
  mapCentre,
  mapDistrict,
  mapZonal,
} from './mappers';

const AREA_SELECT = '*,district:districts(*)';
const CENTRE_SELECT = '*,area:area_supervisors(*,district:districts(*))';
const ZONAL_SELECT = '*,district:districts(*)';

const fetchAreasById = async (): Promise<Map<string, Row>> => {
  const rows = unwrap(await supabase.from('area_supervisors').select('*')) as Row[];
  return new Map(rows.map((r) => [r.id, r]));
};

// ---------------- districts ----------------

export const getDistricts: Handler = async () => {
  const [rows, assignments] = await Promise.all([
    supabase.from('districts').select('*').order('district_number'),
    loadAssignments(),
  ]);
  return (unwrap(rows) as Row[]).map((d) => mapDistrict(d, assignments));
};

export const getDistrictById: Handler = async ({ params }) => {
  const row = unwrap(await supabase.from('districts').select('*').eq('id', params.id).maybeSingle()) as Row | null;
  if (!row) return notFound('District');
  return mapDistrict(row, await loadAssignments());
};

export const createDistrict: Handler = async ({ body }) => {
  await requireRole('admin');
  const row = unwrap(
    await supabase
      .from('districts')
      .insert({ name: body.name, district_number: body.districtNumber, description: body.description })
      .select()
      .single()
  ) as Row;
  return mapDistrict(row, await loadAssignments());
};

export const updateDistrict: Handler = async ({ params, body }) => {
  await requireRole('admin');
  const row = unwrap(
    await supabase
      .from('districts')
      .update({ name: body.name, district_number: body.districtNumber, description: body.description })
      .eq('id', params.id)
      .select()
      .maybeSingle()
  ) as Row | null;
  if (!row) return notFound('District');
  return mapDistrict(row, await loadAssignments());
};

export const deleteDistrict: Handler = async ({ params }) => {
  await requireRole('admin');
  const assignments = await loadAssignments();
  const pastor = assignments.districts.get(params.id);
  if (pastor) throw new ApiError(400, `Cannot delete district with assigned pastor: ${pastor.name}`);
  const { count } = await supabase
    .from('area_supervisors')
    .select('id', { count: 'exact', head: true })
    .eq('district_id', params.id);
  if (count) throw new ApiError(400, 'Cannot delete district with area supervisors');
  unwrap(await supabase.from('districts').delete().eq('id', params.id));
  return { message: 'District removed' };
};

// ---------------- area supervisors ----------------

export const getAreaSupervisors: Handler = async ({ query }) => {
  const me = await getMe();
  let q = supabase.from('area_supervisors').select(AREA_SELECT).order('name');
  if (me.role === 'district_pastor' && me.district_id) q = q.eq('district_id', me.district_id);
  if (query.districtId) q = q.eq('district_id', query.districtId);
  const [rows, assignments] = await Promise.all([q, loadAssignments()]);
  return (unwrap(rows) as Row[]).map((r) => mapArea(r, assignments));
};

export const getAreaSupervisorById: Handler = async ({ params }) => {
  const row = unwrap(
    await supabase.from('area_supervisors').select(AREA_SELECT).eq('id', params.id).maybeSingle()
  ) as Row | null;
  if (!row) return notFound('Area supervisor');
  return mapArea(row, await loadAssignments());
};

export const createAreaSupervisor: Handler = async ({ body }) => {
  const me = await requireRole('admin', 'district_pastor');
  const districtId = me.role === 'district_pastor' ? me.district_id : body.districtId;
  const row = unwrap(
    await supabase.from('area_supervisors').insert({ name: body.name, district_id: districtId }).select(AREA_SELECT).single()
  ) as Row;
  return mapArea(row, await loadAssignments());
};

export const updateAreaSupervisor: Handler = async ({ params, body }) => {
  await requireRole('admin', 'district_pastor', 'area_supervisor');
  const row = unwrap(
    await supabase
      .from('area_supervisors')
      .update({ name: body.name, district_id: body.districtId })
      .eq('id', params.id)
      .select(AREA_SELECT)
      .maybeSingle()
  ) as Row | null;
  if (!row) return notFound('Area supervisor');
  return mapArea(row, await loadAssignments());
};

export const deleteAreaSupervisor: Handler = async ({ params }) => {
  await requireRole('admin', 'district_pastor');
  const assigned = (await loadAssignments()).areas.get(params.id);
  if (assigned) throw new ApiError(400, `Cannot delete area supervisor with assigned user: ${assigned.name}`);
  const { count } = await supabase
    .from('cith_centres')
    .select('id', { count: 'exact', head: true })
    .eq('area_supervisor_id', params.id);
  if (count) throw new ApiError(400, 'Cannot delete area supervisor with CITH centres');
  unwrap(await supabase.from('area_supervisors').delete().eq('id', params.id));
  return { message: 'Area supervisor removed' };
};

// ---------------- zonal supervisors ----------------

const zonalResponse = async (rows: Row[], assignments: Assignments) => {
  const areasById = await fetchAreasById();
  return rows.map((r) => mapZonal(r, assignments, areasById));
};

export const getZonalSupervisors: Handler = async ({ query }) => {
  const me = await getMe();
  let q = supabase.from('zonal_supervisors').select(ZONAL_SELECT).order('name');
  if (me.role === 'district_pastor' && me.district_id) q = q.eq('district_id', me.district_id);
  if (query.districtId) q = q.eq('district_id', query.districtId);
  const [rows, assignments] = await Promise.all([q, loadAssignments()]);
  return zonalResponse(unwrap(rows) as Row[], assignments);
};

export const getZonalSupervisorById: Handler = async ({ params }) => {
  const row = unwrap(
    await supabase.from('zonal_supervisors').select(ZONAL_SELECT).eq('id', params.id).maybeSingle()
  ) as Row | null;
  if (!row) return notFound('Zonal supervisor');
  return (await zonalResponse([row], await loadAssignments()))[0];
};

export const createZonalSupervisor: Handler = async ({ body }) => {
  const me = await requireRole('admin', 'district_pastor');
  const districtId = me.role === 'district_pastor' ? me.district_id : body.districtId;
  const row = unwrap(
    await supabase
      .from('zonal_supervisors')
      .insert({ name: body.name, district_id: districtId, area_supervisor_ids: body.areaSupervisorIds ?? [] })
      .select(ZONAL_SELECT)
      .single()
  ) as Row;
  return (await zonalResponse([row], await loadAssignments()))[0];
};

export const updateZonalSupervisor: Handler = async ({ params, body }) => {
  await requireRole('admin', 'district_pastor', 'zonal_supervisor');
  const row = unwrap(
    await supabase
      .from('zonal_supervisors')
      .update({ name: body.name, district_id: body.districtId, area_supervisor_ids: body.areaSupervisorIds ?? [] })
      .eq('id', params.id)
      .select(ZONAL_SELECT)
      .maybeSingle()
  ) as Row | null;
  if (!row) return notFound('Zonal supervisor');
  return (await zonalResponse([row], await loadAssignments()))[0];
};

export const deleteZonalSupervisor: Handler = async ({ params }) => {
  await requireRole('admin', 'district_pastor');
  const assigned = (await loadAssignments()).zonals.get(params.id);
  if (assigned) throw new ApiError(400, `Cannot delete zonal supervisor with assigned user: ${assigned.name}`);
  unwrap(await supabase.from('zonal_supervisors').delete().eq('id', params.id));
  return { message: 'Zonal supervisor removed' };
};

// ---------------- CITH centres ----------------

export const getCithCentres: Handler = async ({ query }) => {
  const me = await getMe();
  let areaIds: string[] | null = null;

  if (me.role === 'area_supervisor') {
    areaIds = me.area_supervisor_id ? [me.area_supervisor_id] : [];
  } else if (me.role === 'district_pastor') {
    const areas = unwrap(
      await supabase.from('area_supervisors').select('id').eq('district_id', me.district_id)
    ) as Row[];
    areaIds = areas.map((a) => a.id);
  }
  if (query.areaSupervisorIds) areaIds = query.areaSupervisorIds.split(',').filter(Boolean);
  if (query.areaSupervisorId) areaIds = [query.areaSupervisorId];

  let q = supabase.from('cith_centres').select(CENTRE_SELECT).order('name');
  if (areaIds) q = q.in('area_supervisor_id', areaIds);

  const [rows, assignments] = await Promise.all([q, loadAssignments()]);
  return (unwrap(rows) as Row[]).map((r) => mapCentre(r, assignments));
};

export const getCithCentreById: Handler = async ({ params, query }) => {
  const row = unwrap(
    await supabase.from('cith_centres').select(CENTRE_SELECT).eq('id', params.id).maybeSingle()
  ) as Row | null;
  if (!row) return notFound('CITH centre');
  return mapCentre(row, await loadAssignments(), query.populate === 'true');
};

export const createCithCentre: Handler = async ({ body }) => {
  const me = await requireRole('admin', 'district_pastor', 'area_supervisor');
  const areaId = me.role === 'area_supervisor' ? me.area_supervisor_id : body.areaSupervisorId;
  const row = unwrap(
    await supabase
      .from('cith_centres')
      .insert({ name: body.name, location: body.location, area_supervisor_id: areaId })
      .select(CENTRE_SELECT)
      .single()
  ) as Row;
  return mapCentre(row, await loadAssignments());
};

export const updateCithCentre: Handler = async ({ params, body }) => {
  await requireRole('admin', 'district_pastor', 'area_supervisor');
  const row = unwrap(
    await supabase
      .from('cith_centres')
      .update({ name: body.name, location: body.location, area_supervisor_id: body.areaSupervisorId })
      .eq('id', params.id)
      .select(CENTRE_SELECT)
      .maybeSingle()
  ) as Row | null;
  if (!row) return notFound('CITH centre');
  return mapCentre(row, await loadAssignments());
};

export const deleteCithCentre: Handler = async ({ params }) => {
  await requireRole('admin', 'district_pastor', 'area_supervisor');
  const leaders = (await loadAssignments()).centres.get(params.id) ?? [];
  if (leaders.length) {
    throw new ApiError(400, `Cannot delete CITH centre with assigned leaders: ${leaders.map((l) => l.name).join(', ')}`);
  }
  unwrap(await supabase.from('cith_centres').delete().eq('id', params.id));
  return { message: 'CITH centre removed' };
};

// ---------------- public (signed-out) lookups for registration ----------------

const rpcRows = async (fn: string): Promise<Row[]> => unwrap(await supabase.rpc(fn)) as Row[];

export const publicDistricts: Handler = async () =>
  (await rpcRows('public_districts')).map((d) => ({
    _id: d.id,
    name: d.name,
    districtNumber: d.district_number,
    description: d.description ?? undefined,
    isAssigned: !!d.assigned_name,
    assignedPastor: d.assigned_name ? { name: d.assigned_name } : null,
    displayText: d.assigned_name ? `Pastored by ${d.assigned_name}` : 'Unassigned - Available for Assignment',
    pastorName: d.assigned_name ?? 'Unassigned',
  }));

export const publicAreaSupervisors: Handler = async () =>
  (await rpcRows('public_area_supervisors')).map((a) => ({
    _id: a.id,
    name: a.name,
    districtId: { _id: a.district_id, name: a.district_name, districtNumber: a.district_number },
    isAssigned: !!a.assigned_name,
    assignedSupervisor: a.assigned_name ? { name: a.assigned_name } : null,
    displayText: a.assigned_name ? `Supervised by ${a.assigned_name}` : 'Unassigned - Available for Assignment',
    supervisorName: a.assigned_name ?? 'Unassigned',
  }));

export const publicZonalSupervisors: Handler = async () => {
  const [zonals, areas] = await Promise.all([rpcRows('public_zonal_supervisors'), rpcRows('public_area_supervisors')]);
  const areasById = new Map(areas.map((a) => [a.id, a]));
  return zonals.map((z) => ({
    _id: z.id,
    name: z.name,
    districtId: { _id: z.district_id, name: z.district_name, districtNumber: z.district_number },
    areaSupervisorIds: (z.area_supervisor_ids as string[]).map((id) => ({
      _id: id,
      name: areasById.get(id)?.name ?? '',
      supervisorName: areasById.get(id)?.assigned_name ?? 'Unassigned',
    })),
    isAssigned: !!z.assigned_name,
    assignedSupervisor: z.assigned_name ? { name: z.assigned_name } : null,
    displayText: z.assigned_name ? `Supervised by ${z.assigned_name}` : 'Unassigned - Available for Assignment',
    supervisorName: z.assigned_name ?? 'Unassigned',
  }));
};

export const publicCithCentres: Handler = async () =>
  (await rpcRows('public_cith_centres')).map((c) => {
    const leaders: string[] = c.leader_names ?? [];
    return {
      _id: c.id,
      name: c.name,
      location: c.location,
      areaSupervisorId: { _id: c.area_supervisor_id, name: c.area_name, districtId: c.district_id },
      isAssigned: leaders.length > 0,
      displayText: leaders.length ? `Led by ${leaders.join(', ')}` : 'Unassigned - Available for Assignment',
      leaderName: leaders.length ? leaders.join(', ') : 'Unassigned',
      leaderCount: leaders.length,
      maxLeaders: 2,
      hasVacancy: leaders.length < 2,
    };
  });
