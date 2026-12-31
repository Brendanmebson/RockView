// Row (snake_case, Postgres) -> legacy API shape (camelCase, `_id`, populated refs)
// that the UI was written against.
import { supabase } from '../../lib/supabase';
import { Row, unwrap } from './core';

const orUndefined = <T>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);

export const DISTRICT_COLS = 'id,name,district_number,description,created_at,updated_at';

export const mapDistrictRef = (d: Row | null | undefined) =>
  d
    ? {
        _id: d.id,
        name: d.name,
        districtNumber: d.district_number,
        description: orUndefined(d.description),
        createdAt: d.created_at,
        updatedAt: d.updated_at,
      }
    : undefined;

export const mapAreaRef = (a: Row | null | undefined, populateDistrict = true) =>
  a
    ? {
        _id: a.id,
        name: a.name,
        districtId: populateDistrict && a.district ? mapDistrictRef(a.district) : a.district_id,
        createdAt: a.created_at,
        updatedAt: a.updated_at,
      }
    : undefined;

// ---- people assigned to positions -------------------------------------------------

export type Assignee = { _id: string; name: string; email: string; phone: string };

export type Assignments = {
  districts: Map<string, Assignee>;
  areas: Map<string, Assignee>;
  zonals: Map<string, Assignee>;
  centres: Map<string, Assignee[]>;
};

export const loadAssignments = async (): Promise<Assignments> => {
  const rows = unwrap(
    await supabase
      .from('profiles')
      .select('id,name,email,phone,role,district_id,area_supervisor_id,zonal_supervisor_id,cith_centre_id')
      .in('role', ['district_pastor', 'area_supervisor', 'zonal_supervisor', 'cith_centre'])
      .order('created_at')
  ) as Row[];

  const maps: Assignments = { districts: new Map(), areas: new Map(), zonals: new Map(), centres: new Map() };
  for (const r of rows) {
    const who: Assignee = { _id: r.id, name: r.name, email: r.email, phone: r.phone };
    if (r.role === 'district_pastor' && r.district_id) maps.districts.set(r.district_id, who);
    else if (r.role === 'area_supervisor' && r.area_supervisor_id) maps.areas.set(r.area_supervisor_id, who);
    else if (r.role === 'zonal_supervisor' && r.zonal_supervisor_id) maps.zonals.set(r.zonal_supervisor_id, who);
    else if (r.role === 'cith_centre' && r.cith_centre_id) {
      maps.centres.set(r.cith_centre_id, [...(maps.centres.get(r.cith_centre_id) ?? []), who]);
    }
  }
  return maps;
};

// ---- organisation entities ---------------------------------------------------------

export const mapDistrict = (d: Row, a: Assignments) => {
  const pastor = a.districts.get(d.id);
  return {
    ...mapDistrictRef(d),
    isAssigned: !!pastor,
    assignedPastor: pastor ?? null,
    pastorName: pastor ? pastor.name : 'Unassigned',
    contactEmail: pastor ? pastor.email : null,
    contactPhone: pastor ? pastor.phone : null,
  };
};

export const mapArea = (row: Row, a: Assignments) => {
  const sup = a.areas.get(row.id);
  return {
    ...mapAreaRef(row),
    isAssigned: !!sup,
    assignedSupervisor: sup ?? null,
    supervisorName: sup ? sup.name : 'Unassigned',
    contactEmail: sup ? sup.email : null,
    contactPhone: sup ? sup.phone : null,
  };
};

export const mapZonal = (row: Row, a: Assignments, areasById: Map<string, Row>) => {
  const sup = a.zonals.get(row.id);
  const areaIds: string[] = row.area_supervisor_ids ?? [];
  return {
    _id: row.id,
    name: row.name,
    districtId: row.district ? mapDistrictRef(row.district) : row.district_id,
    areaSupervisorIds: areaIds.map((id) => mapAreaRef(areasById.get(id), false) ?? id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isAssigned: !!sup,
    assignedSupervisor: sup ?? null,
    supervisorName: sup ? sup.name : 'Unassigned',
    contactEmail: sup ? sup.email : null,
    contactPhone: sup ? sup.phone : null,
  };
};

export const mapCentre = (row: Row, a: Assignments, populateDistrict = true) => {
  const leaders = a.centres.get(row.id) ?? [];
  const area = row.area as Row | null | undefined;
  return {
    _id: row.id,
    name: row.name,
    location: row.location,
    areaSupervisorId: area ? mapAreaRef(area, populateDistrict) : row.area_supervisor_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isAssigned: leaders.length > 0,
    assignedLeaders: leaders.map(({ _id, name, email, phone }) => ({ _id, name, email, phone })),
    leaderName: leaders.length ? leaders.map((l) => l.name).join(', ') : 'Unassigned',
    contactEmail: leaders[0]?.email ?? null,
    contactPhone: leaders[0]?.phone ?? null,
    leaderCount: leaders.length,
    hasVacancy: leaders.length < 2,
    maxLeaders: 2,
    areaSupervisorName: area?.name ?? 'Unknown Area',
    districtName: area?.district?.name ?? 'Unknown District',
  };
};

// ---- users --------------------------------------------------------------------------

const DISTRICT_REF = 'district:districts(id,name,district_number)';
const AREA_REF = `id,name,district_id,${DISTRICT_REF}`;

export const PROFILE_SELECT = `*,
  cith_centre:cith_centres(id,name,location,area_supervisor_id,area:area_supervisors(${AREA_REF})),
  area_supervisor:area_supervisors(${AREA_REF}),
  zonal_supervisor:zonal_supervisors(id,name,district_id,${DISTRICT_REF}),
  district:districts(id,name,district_number)`;

const refDistrict = (d: Row | null | undefined) =>
  d ? { _id: d.id, name: d.name, districtNumber: d.district_number } : undefined;

const refArea = (a: Row | null | undefined) =>
  a ? { _id: a.id, name: a.name, districtId: a.district ? refDistrict(a.district) : a.district_id } : undefined;

export const mapUser = (p: Row) => ({
  _id: p.id,
  email: p.email,
  name: p.name,
  phone: p.phone,
  role: p.role,
  isActive: p.is_active,
  createdAt: p.created_at,
  updatedAt: p.updated_at,
  cithCentreId: p.cith_centre
    ? {
        _id: p.cith_centre.id,
        name: p.cith_centre.name,
        location: p.cith_centre.location,
        areaSupervisorId: p.cith_centre.area ? refArea(p.cith_centre.area) : p.cith_centre.area_supervisor_id,
      }
    : undefined,
  areaSupervisorId: refArea(p.area_supervisor),
  zonalSupervisorId: p.zonal_supervisor
    ? {
        _id: p.zonal_supervisor.id,
        name: p.zonal_supervisor.name,
        districtId: p.zonal_supervisor.district ? refDistrict(p.zonal_supervisor.district) : p.zonal_supervisor.district_id,
      }
    : undefined,
  districtId: refDistrict(p.district),
});

// ---- reports -------------------------------------------------------------------------

const PERSON = 'id,name,email,role';

export const REPORT_SELECT = `*,
  centre:cith_centres(id,name,location,area:area_supervisors(id,name,district:districts(id,name,district_number,description))),
  submitter:profiles!weekly_reports_submitted_by_fkey(${PERSON}),
  area_approver:profiles!weekly_reports_area_approved_by_fkey(${PERSON}),
  zonal_approver:profiles!weekly_reports_zonal_approved_by_fkey(${PERSON}),
  district_approver:profiles!weekly_reports_district_approved_by_fkey(${PERSON}),
  rejecter:profiles!weekly_reports_rejected_by_fkey(${PERSON})`;

const person = (p: Row | null | undefined) => (p ? { _id: p.id, name: p.name, email: p.email, role: p.role } : undefined);

export const mapReport = (r: Row) => {
  const centre = r.centre as Row | null;
  const area = centre?.area as Row | null | undefined;
  return {
    _id: r.id,
    cithCentreId: centre
      ? {
          _id: centre.id,
          name: centre.name,
          location: centre.location,
          areaSupervisorId: area
            ? {
                _id: area.id,
                name: area.name,
                districtId: area.district
                  ? {
                      _id: area.district.id,
                      name: area.district.name,
                      districtNumber: area.district.district_number,
                      description: orUndefined(area.district.description),
                    }
                  : undefined,
              }
            : undefined,
        }
      : { _id: r.cith_centre_id ?? '', name: 'Unknown Centre', location: 'Unknown Location', leaderName: 'Unknown Leader' },
    week: r.week,
    eventType: r.event_type || 'regular_service',
    eventDescription: r.event_description || '',
    data: {
      male: r.male ?? 0,
      female: r.female ?? 0,
      children: r.children ?? 0,
      offerings: Number(r.offerings ?? 0),
      numberOfTestimonies: r.number_of_testimonies ?? 0,
      numberOfFirstTimers: r.number_of_first_timers ?? 0,
      firstTimersFollowedUp: r.first_timers_followed_up ?? 0,
      firstTimersConvertedToCITH: r.first_timers_converted_to_cith ?? 0,
      modeOfMeeting: r.mode_of_meeting || 'physical',
      remarks: r.remarks || '',
    },
    status: r.status,
    submittedBy: person(r.submitter) ?? { _id: '', name: 'Unknown User', email: 'unknown@example.com' },
    submittedAt: r.submitted_at,
    areaApprovedBy: person(r.area_approver),
    areaApprovedAt: orUndefined(r.area_approved_at),
    zonalApprovedBy: person(r.zonal_approver),
    zonalApprovedAt: orUndefined(r.zonal_approved_at),
    districtApprovedBy: person(r.district_approver),
    districtApprovedAt: orUndefined(r.district_approved_at),
    rejectionReason: orUndefined(r.rejection_reason),
    rejectedBy: person(r.rejecter),
    rejectedAt: orUndefined(r.rejected_at),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
};

// ---- notifications & messages ----------------------------------------------------------

export const mapNotification = (n: Row) => ({
  _id: n.id,
  title: n.title,
  message: n.message,
  type: n.type,
  read: n.read,
  createdAt: n.created_at,
  actionUrl: orUndefined(n.action_url),
  sender: person(n.sender_profile),
  metadata: { reportId: orUndefined(n.report_id), messageId: orUndefined(n.message_id) },
});

export const mapMessage = (m: Row) => ({
  _id: m.id,
  from: person(m.sender) ?? { _id: m.from_user },
  to: person(m.recipient) ?? { _id: m.to_user },
  subject: m.subject,
  content: m.content,
  isRead: m.is_read,
  readAt: orUndefined(m.read_at),
  messageType: m.message_type,
  priority: m.priority,
  category: m.category,
  createdAt: m.created_at,
  updatedAt: m.created_at,
});

export const mapPositionRequest = (r: Row) => ({
  _id: r.id,
  userId: r.user ? { _id: r.user.id, name: r.user.name, email: r.user.email, role: r.user.role } : r.user_id,
  currentRole: r.previous_role,
  newRole: r.new_role,
  targetId: r.target_id,
  status: r.status,
  reviewedBy: person(r.reviewer),
  reviewedAt: orUndefined(r.reviewed_at),
  rejectionReason: orUndefined(r.rejection_reason),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
