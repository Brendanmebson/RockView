// Axios-compatible client backed by Supabase.
//
// The UI was written against a REST API (`api.get('/reports?limit=10')` returning `{ data }`).
// Rather than rewrite every call site, each route is mapped to a Supabase query or RPC here, and
// results are returned in the same shape the components already expect. There is no server:
// authorisation is enforced by Postgres row level security (see supabase/migrations).
import { ApiError, Handler, RequestContext } from './routes/core';
import * as exportsRoutes from './routes/exports';
import * as inbox from './routes/inbox';
import * as org from './routes/org';
import * as reports from './routes/reports';
import * as users from './routes/users';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
type Route = { method: Method; pattern: RegExp; keys: string[]; handler: Handler };

const routes: Route[] = [];

const on = (method: Method, path: string, handler: Handler) => {
  const keys: string[] = [];
  const source = path.replace(/:([A-Za-z]+)/g, (_, key: string) => {
    keys.push(key);
    return '([^/]+)';
  });
  routes.push({ method, pattern: new RegExp(`^${source}/?$`), keys, handler });
};

// Order matters: fixed paths must be registered before `/:id` variants.

// public (signed out)
on('GET', '/public/districts', org.publicDistricts);
on('GET', '/public/area-supervisors', org.publicAreaSupervisors);
on('GET', '/public/zonal-supervisors', org.publicZonalSupervisors);
on('GET', '/public/cith-centres', org.publicCithCentres);

// auth / profile
on('GET', '/auth/profile', users.getProfile);
on('PUT', '/auth/profile', users.updateProfile);
on('PUT', '/auth/change-password', users.changePassword);
on('DELETE', '/auth/delete-account', users.deleteAccount);
on('GET', '/auth/users', users.listUsers);
on('POST', '/auth/position-change-request', users.submitPositionChangeRequest);
on('GET', '/auth/position-change-requests', users.listPositionChangeRequests);
on('PUT', '/auth/position-change-requests/:id/approve', users.approvePositionChangeRequest);
on('PUT', '/auth/position-change-requests/:id/reject', users.rejectPositionChangeRequest);

// users (admin)
on('GET', '/users', users.listUsers);
on('GET', '/users/stats', users.userStats);
on('PUT', '/users/:id/role', users.updateUserRole);
on('DELETE', '/users/:id', users.deleteUser);

// organisation
on('GET', '/districts', org.getDistricts);
on('POST', '/districts', org.createDistrict);
on('GET', '/districts/:id', org.getDistrictById);
on('PUT', '/districts/:id', org.updateDistrict);
on('DELETE', '/districts/:id', org.deleteDistrict);

on('GET', '/area-supervisors', org.getAreaSupervisors);
on('POST', '/area-supervisors', org.createAreaSupervisor);
on('GET', '/area-supervisors/:id', org.getAreaSupervisorById);
on('PUT', '/area-supervisors/:id', org.updateAreaSupervisor);
on('DELETE', '/area-supervisors/:id', org.deleteAreaSupervisor);

on('GET', '/zonal-supervisors', org.getZonalSupervisors);
on('POST', '/zonal-supervisors', org.createZonalSupervisor);
on('GET', '/zonal-supervisors/:id', org.getZonalSupervisorById);
on('PUT', '/zonal-supervisors/:id', org.updateZonalSupervisor);
on('DELETE', '/zonal-supervisors/:id', org.deleteZonalSupervisor);

on('GET', '/cith-centres', org.getCithCentres);
on('POST', '/cith-centres', org.createCithCentre);
on('GET', '/cith-centres/:id', org.getCithCentreById);
on('PUT', '/cith-centres/:id', org.updateCithCentre);
on('DELETE', '/cith-centres/:id', org.deleteCithCentre);

// reports
on('GET', '/reports', reports.getReports);
on('POST', '/reports', reports.submitReport);
on('GET', '/reports/summary', reports.getReportSummary);
on('GET', '/reports/stats', reports.getReportStats);
on('GET', '/reports/recent', reports.getRecentReports);
on('GET', '/reports/:id', reports.getReportById);
on('PUT', '/reports/:id', reports.updateReport);
on('DELETE', '/reports/:id', reports.deleteReport);
on('GET', '/reports/:id/edit', reports.getReportForEdit);
on('PUT', '/reports/:id/approve', reports.approveReport);
on('PUT', '/reports/:id/reject', reports.rejectReport);
on('PUT', '/reports/:id/admin-comprehensive-edit', reports.adminComprehensiveEdit);

// exports
on('GET', '/export/excel', exportsRoutes.exportReportsExcel);
on('GET', '/export/report/:id', exportsRoutes.exportSingleReport);

// notifications
on('GET', '/notifications', inbox.getNotifications);
on('GET', '/notifications/unread-count', inbox.getNotificationUnreadCount);
on('PUT', '/notifications/mark-all-read', inbox.markAllNotificationsRead);
on('PUT', '/notifications/:id/read', inbox.markNotificationRead);

// messages
on('GET', '/messages/conversations', inbox.getConversations);
on('GET', '/messages/conversation/:userId', inbox.getConversationMessages);
on('GET', '/messages/users', inbox.getAvailableUsers);
on('GET', '/messages/unread/count', inbox.getMessageUnreadCount);
on('POST', '/messages/send', inbox.sendMessage);
on('PUT', '/messages/mark-read', inbox.markMessagesRead);
on('DELETE', '/messages/:id', inbox.deleteMessage);

// ---------------------------------------------------------------------------

type RequestConfig = {
  params?: Record<string, string | number | boolean | undefined>;
  /** Accepted for axios compatibility; export routes always return a Blob. */
  responseType?: string;
};

export type ApiResponse<T = any> = { data: T; status: number };

const request = async <T = any>(method: Method, url: string, body?: unknown, config?: RequestConfig): Promise<ApiResponse<T>> => {
  const [path, search = ''] = url.split('?');
  const query: Record<string, string> = Object.fromEntries(new URLSearchParams(search));
  for (const [key, value] of Object.entries(config?.params ?? {})) {
    if (value !== undefined) query[key] = String(value);
  }

  for (const route of routes) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(path);
    if (!match) continue;
    const params = Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]));
    const ctx: RequestContext = { params, query, body: (body as Record<string, unknown>) ?? {} };
    try {
      const data = (await route.handler(ctx)) as T;
      return { data, status: method === 'POST' ? 201 : 200 };
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.response.status === 401 && !window.location.pathname.startsWith('/login')) {
          window.location.href = '/login';
        }
        throw error;
      }
      console.error(`API ${method} ${path} failed:`, error);
      throw new ApiError(500, error instanceof Error ? error.message : 'Unexpected error');
    }
  }
  throw new ApiError(404, `No route for ${method} ${path}`);
};

const api = {
  get: <T = any>(url: string, config?: RequestConfig) => request<T>('GET', url, undefined, config),
  post: <T = any>(url: string, body?: unknown, config?: RequestConfig) => request<T>('POST', url, body, config),
  put: <T = any>(url: string, body?: unknown, config?: RequestConfig) => request<T>('PUT', url, body, config),
  delete: <T = any>(url: string, config?: RequestConfig) => request<T>('DELETE', url, undefined, config),
};

export default api;
