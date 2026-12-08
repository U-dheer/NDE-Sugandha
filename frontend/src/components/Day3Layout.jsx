import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import CompanyLogo from './CompanyLogo';

const links = [
  { to: '/suppliers', label: 'Suppliers' },
  { to: '/purchase-orders', label: 'Purchase Orders' },
  { to: '/grn', label: 'GRN' },
  { to: '/rts', label: 'RTS' },
  { to: '/inventory-stock', label: 'Inventory' },
  { to: '/stock-adjustments', label: 'Adjustments' },
  { to: '/stock-alerts', label: 'Alerts' },
  { to: '/stock-reports', label: 'Reports' },
];

export default function Day3Layout({ title, children }) {
  const { user, logout } = useAuth();
  const { branding } = useBranding();

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-5">
          <Link to="/dashboard" className="flex items-center gap-2">
            <CompanyLogo size={32} />
            <span className="text-base font-semibold text-gray-900">{branding.displayName}</span>
          </Link>
          <nav className="flex items-center gap-2">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) => `px-3 py-1.5 text-sm rounded-lg transition ${
                  isActive ? 'bg-slate-900 text-white' : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-600 hidden sm:block">{user?.fullName}</span>
          <button
            onClick={logout}
            className="px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 rounded-lg"
          >
            Sign Out
          </button>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-5">{title}</h1>
        {children}
      </main>
    </div>
  );
}
