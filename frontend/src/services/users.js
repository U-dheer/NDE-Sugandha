import api from './api';

export const usersApi = {
  list:               ()                   => api.get('/users'),
  get:                (id)                 => api.get(`/users/${id}`),
  listRoles:          ()                   => api.get('/users/roles'),
  create:             (payload)            => api.post('/users', payload),
  update:             (id, payload)        => api.patch(`/users/${id}`, payload),
  resetPassword:      (id, newPassword)    => api.post(`/users/${id}/reset-password`, { newPassword }),
  getPermissions:     (id)                 => api.get(`/users/${id}/permissions`),
  updatePermissions:  (id, overrides)      => api.put(`/users/${id}/permissions`, { overrides }),
  remove:             (id)                 => api.delete(`/users/${id}`),
  setPasscode:        (id, passcode)       => api.post(`/users/${id}/set-passcode`, { passcode }),
  removePasscode:     (id)                 => api.delete(`/users/${id}/passcode`),
};
