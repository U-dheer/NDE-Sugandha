import { useNavigate } from 'react-router-dom';
import RepBottomNav from '../components/RepBottomNav';
import PrinterSetupPanel from '../components/PrinterSetupPanel';

export default function RepPrinterSetup() {
  const navigate = useNavigate();

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base, #f1f5f9)', paddingBottom: 80 }}>

      {/* Header */}
      <div style={{ background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)', padding: '20px 20px 24px' }}>
        <button
          onClick={() => navigate('/rep/dashboard')}
          style={{
            background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff',
            borderRadius: 8, padding: '6px 12px', fontSize: 12, cursor: 'pointer', marginBottom: 14,
          }}
        >
          ← Dashboard
        </button>
        <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, letterSpacing: 2, textTransform: 'uppercase' }}>
          Settings
        </div>
        <div style={{ color: '#fff', fontSize: 22, fontWeight: 800, marginTop: 4, display: 'flex', alignItems: 'center', gap: 10 }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5"/>
          </svg>
          Link Device
        </div>
        <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, marginTop: 6 }}>
          Connect a Bluetooth printer to print invoices wirelessly
        </div>
      </div>

      {/* Panel */}
      <div style={{ padding: 16 }}>
        <div style={{
          background: 'var(--surface, #fff)', borderRadius: 16,
          border: '1px solid var(--border, #e2e8f0)',
          padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
        }}>
          <PrinterSetupPanel />
        </div>

        {/* Info card */}
        <div style={{
          marginTop: 16, padding: '14px 16px', borderRadius: 12,
          background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.2)',
          fontSize: 13, color: 'var(--text-2, #475569)', lineHeight: 1.7,
        }}>
          <div style={{ fontWeight: 700, color: 'var(--text-1, #1e293b)', marginBottom: 4 }}>
            Which method should I use?
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)' }}>
              <strong style={{ color: '#6ee7b7' }}>Classic BT (Recommended)</strong> — works with most thermal printers including MTP-3 series.
              Pair via phone Bluetooth settings, then tap <strong>Print Receipt</strong> on the invoice screen.
            </div>
            <div style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(100,116,139,0.08)', border: '1px solid rgba(100,116,139,0.2)' }}>
              <strong style={{ color: 'var(--text-1, #1e293b)' }}>BLE / Web Bluetooth</strong> — only for newer printers with BLE (Bluetooth 4.0+).
              Use the BLE tab to scan and link directly from the browser.
            </div>
          </div>
        </div>
      </div>

      <RepBottomNav active="" />
    </div>
  );
}
