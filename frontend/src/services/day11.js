import api from './api';

/** Per-batch import; large Excel files are committed in chunks from the UI */
const longTimeout = { timeout: 300000 };

export const importsApi = {
  validate: (body) => api.post('/imports/validate', body, longTimeout),
  commit: (body) => api.post('/imports/commit', body, longTimeout),
  listLogs: (params) => api.get('/imports/logs', { params }),
  getLog: (id) => api.get(`/imports/logs/${id}`),
  errorsCsvUrl: (id) => `/api/imports/logs/${id}/errors.csv`,
  listTemplates: () => api.get('/imports/mapping-templates'),
  createTemplate: (body) => api.post('/imports/mapping-templates', body),
  deleteTemplate: (id) => api.delete(`/imports/mapping-templates/${id}`),
  downloadErrorsCsv: (id) =>
    api.get(`/imports/logs/${id}/errors.csv`, { responseType: 'blob', timeout: 60000 }),
};

export const notificationsApi = {
  list: (params) => api.get('/notifications', { params }),
  unreadCount: () => api.get('/notifications/unread-count'),
  markRead: (id) => api.patch(`/notifications/${id}/read`),
  readAll: () => api.post('/notifications/read-all'),
};
