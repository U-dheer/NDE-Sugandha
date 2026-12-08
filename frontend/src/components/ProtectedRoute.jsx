import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hasPermission } from '../utils/permissions';

/**
 * ProtectedRoute
 *
 * Props:
 *   permission  — module key (string). If provided, checks user.permissions[].
 *   roles       — role array (string[]). Fallback if no permission prop given.
 *
 * Priority: permission > roles > authenticated-only
 */
export default function ProtectedRoute({ children, permission, roles, restrictRoles }) {
  const { user, loading, isAuthenticated } = useAuth();

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--bg)', flexDirection: 'column', gap: '16px',
      }}>
        <div style={{
          width: '40px', height: '40px',
          border: '3px solid var(--border)',
          borderTopColor: 'var(--accent)',
          borderRadius: '50%',
          animation: 'spin 0.7s linear infinite',
        }} />
        <span style={{ color: 'var(--text-3)', fontSize: '13px' }}>Loading…</span>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!isAuthenticated) return <Navigate to="/login" replace />;

  // Permission-based check (overrides role check if permissions are loaded)
  if (permission) {
    const perms = user?.permissions;
    if (Array.isArray(perms) && !hasPermission(perms, permission)) {
      return <Navigate to="/unauthorized" replace />;
    }
    if (!Array.isArray(perms) && roles && !roles.includes(user?.role)) {
      return <Navigate to="/unauthorized" replace />;
    }
    if (Array.isArray(restrictRoles) && restrictRoles.length > 0 && !restrictRoles.includes(user?.role)) {
      return <Navigate to="/unauthorized" replace />;
    }
    return children;
  }

  // Role-based check (legacy / fallback)
  if (roles && !roles.includes(user?.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children;
}
