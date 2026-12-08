import { useState, useEffect } from 'react';
import {
  isBluetoothSupported, getSavedPrinter, clearSavedPrinter,
  scanAndPairPrinter, sendToPrinter,
} from '../services/bluetoothPrint';
import { buildInvoiceReceipt, getSavedPaperWidth, PAPER_80, PAPER_58, preloadReceiptBranding } from '../services/escpos';

export default function PrinterSetupPanel() {
  const [printer,  setPrinter]  = useState(() => getSavedPrinter());
  const [scanning, setScanning] = useState(false);
  const [testing,  setTesting]  = useState(false);
  const [status,   setStatus]   = useState('');  // '' | 'ok' | 'error'
  const [msg,      setMsg]      = useState('');
  const [paperW,   setPaperW]   = useState(() => getSavedPaperWidth());
  const [tab,      setTab]      = useState('classic'); // 'classic' | 'ble'

  useEffect(() => {
    const onFocus = () => setPrinter(getSavedPrinter());
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  function changePaper(w) {
    setPaperW(w);
    localStorage.setItem('bt_paper_width', String(w));
  }

  async function handleScan() {
    setScanning(true); setStatus(''); setMsg('');
    try {
      const info = await scanAndPairPrinter();
      setPrinter(info);
      setStatus('ok');
      setMsg(`Linked: ${info.name}`);
    } catch (err) {
      setStatus('error');
      if (err.message === 'WEB_BLUETOOTH_UNSUPPORTED') {
        setMsg('Web Bluetooth not supported. Use Chrome or Edge.');
      } else if (err.name === 'NotFoundError') {
        setMsg('No device selected.');
      } else if (err.message === 'NO_WRITABLE_CHARACTERISTIC') {
        const saved = getSavedPrinter();
        if (saved) { setPrinter(saved); setStatus('ok'); setMsg(`${saved.name} linked. Try a test print to verify.`); }
        else setMsg('Device found but no print characteristic. It may not be a supported printer.');
      } else {
        setMsg(err.message || 'Pairing failed.');
      }
    } finally { setScanning(false); }
  }

  async function handleTestPrint() {
    setTesting(true); setStatus(''); setMsg('');
    try {
      await preloadReceiptBranding();
      const receipt = buildInvoiceReceipt({
        invoiceNumber: 'TEST-001',
        date: new Date().toLocaleDateString('en-GB'),
        shopName: 'Test Shop',
        shopAddress: '123 Main Street, Colombo',
        items: [
          { productName: 'Sample Product A', qty: 2, billingPrice: 150, lineTotal: 300 },
          { productName: 'Sample Product B', qty: 1, billingPrice: 200, lineTotal: 200 },
        ],
        subtotal: 500, total: 500, balanceDue: 500,
      }, paperW);
      await sendToPrinter(receipt);
      setStatus('ok');
      setMsg('Test page sent to printer!');
    } catch (err) {
      setStatus('error');
      if (err.message === 'NO_DEVICE') setMsg('Printer not found. Scan & link again.');
      else if (err.message === 'WEB_BLUETOOTH_UNSUPPORTED') setMsg('Web Bluetooth not supported on this browser.');
      else setMsg(err.message || 'Print failed.');
    } finally { setTesting(false); }
  }

  function handleRemove() {
    clearSavedPrinter(); setPrinter(null); setStatus(''); setMsg('');
  }

  const btOk = isBluetoothSupported();

  return (
    <div>
      {/* Tab switcher */}
      <div style={{ display: 'flex', gap: 0, marginBottom: 18, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
        {[
          { key: 'classic', label: 'Classic BT (Recommended)' },
          { key: 'ble',     label: 'BLE / Web Bluetooth' },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            style={{
              flex: 1, padding: '10px 8px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
              border: 'none', transition: 'all 0.15s',
              background: tab === t.key ? 'var(--accent, #3b82f6)' : 'var(--surface-2, rgba(255,255,255,0.05))',
              color: tab === t.key ? '#fff' : 'var(--text-3)',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Classic BT tab ── */}
      {tab === 'classic' && (
        <div>
          <div style={{
            padding: '14px 16px', borderRadius: 12, marginBottom: 16,
            background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)',
          }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: '#6ee7b7', marginBottom: 6 }}>
              ✓ Works with your MTP-3 / Classic Bluetooth printer
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: 1.7 }}>
              Pair the printer once in your phone's Bluetooth settings. After pairing, use the
              <strong style={{ color: 'var(--text-2)' }}> Print Receipt</strong> button on the invoice success screen — your phone will show the printer in the system print dialog.
            </div>
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 10 }}>
            One-time setup steps
          </div>

          {[
            { n: 1, title: 'Pair printer via phone settings', desc: 'Go to Settings → Bluetooth on your Android phone. Turn on the printer, then tap its name (MTP-3_BA35, PIN: 0000) to pair.' },
            { n: 2, title: 'Install Mopria Print Service', desc: 'Open Play Store and install "Mopria Print Service" (free, by Mopria Alliance). This lets Android send jobs to Bluetooth printers.' },
            { n: 3, title: 'Enable Mopria in print settings', desc: 'Go to Settings → General Management → Print → Mopria Print Service and turn it On.' },
            { n: 4, title: 'Print an invoice', desc: 'On the invoice success screen tap "Print Receipt". In the print dialog, select your printer and tap Print.' },
          ].map(step => (
            <div key={step.n} style={{
              display: 'flex', gap: 12, marginBottom: 12,
              padding: '12px 14px', borderRadius: 10,
              background: 'var(--surface-2, rgba(255,255,255,0.04))',
              border: '1px solid var(--border)',
            }}>
              <div style={{
                width: 24, height: 24, borderRadius: '50%', flexShrink: 0,
                background: 'var(--accent, #3b82f6)', color: '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 800,
              }}>{step.n}</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)', marginBottom: 3 }}>{step.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: 1.6 }}>{step.desc}</div>
              </div>
            </div>
          ))}

          <div style={{
            padding: '10px 14px', borderRadius: 8, fontSize: 12, lineHeight: 1.6,
            background: 'rgba(245,158,11,0.07)', border: '1px solid rgba(245,158,11,0.2)',
            color: '#fbbf24',
          }}>
            <strong>Note:</strong> On Samsung phones the path may be Settings → Connections → More connection settings → Printing.
          </div>
        </div>
      )}

      {/* ── BLE / Web Bluetooth tab ── */}
      {tab === 'ble' && (
        <div>
          {!btOk && (
            <div style={{
              padding: '12px 16px', borderRadius: 10, marginBottom: 16,
              background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)',
              fontSize: 13, color: '#fbbf24', lineHeight: 1.7,
            }}>
              <strong>Web Bluetooth not available on this browser.</strong><br />
              Use <strong>Chrome or Edge</strong> on Android or Windows/Mac to pair a BLE printer.
            </div>
          )}

          {/* Printer status card */}
          <div style={{
            padding: '16px 18px', borderRadius: 12, marginBottom: 16,
            background: printer ? 'rgba(16,185,129,0.06)' : 'var(--surface-2, rgba(0,0,0,0.15))',
            border: `1px solid ${printer ? 'rgba(16,185,129,0.25)' : 'var(--border)'}`,
            display: 'flex', alignItems: 'center', gap: 14,
          }}>
            <div style={{
              width: 44, height: 44, borderRadius: '50%', flexShrink: 0,
              background: printer ? 'rgba(16,185,129,0.15)' : 'rgba(100,116,139,0.15)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
            }}>
              {printer ? '🖨️' : '📵'}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)', marginBottom: 2 }}>
                {printer ? printer.name : 'No BLE printer linked'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                {printer
                  ? 'BLE printer ready — use Bluetooth Print on invoices'
                  : 'Tap "Scan & Link Printer" to connect a BLE thermal printer'}
              </div>
            </div>
            {printer && (
              <span style={{
                fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20,
                background: 'rgba(16,185,129,0.12)', color: '#6ee7b7',
                border: '1px solid rgba(16,185,129,0.25)', whiteSpace: 'nowrap',
              }}>LINKED</span>
            )}
          </div>

          {/* Paper size */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-3)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Paper Width
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              {[{ w: PAPER_80, label: '80 mm (standard)' }, { w: PAPER_58, label: '58 mm (small)' }].map(opt => (
                <button
                  key={opt.w}
                  onClick={() => changePaper(opt.w)}
                  style={{
                    flex: 1, padding: '10px 0', borderRadius: 8, fontSize: 13, fontWeight: 600,
                    cursor: 'pointer', transition: 'all 0.15s',
                    background: paperW === opt.w ? 'var(--accent, #3b82f6)' : 'var(--surface-2, rgba(255,255,255,0.05))',
                    border: `1px solid ${paperW === opt.w ? 'var(--accent, #3b82f6)' : 'var(--border)'}`,
                    color: paperW === opt.w ? '#fff' : 'var(--text-2)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div style={{ display: 'grid', gap: 10 }}>
            <button
              onClick={handleScan}
              disabled={scanning || !btOk}
              style={{
                padding: '13px 20px', borderRadius: 10, fontSize: 14, fontWeight: 600,
                cursor: (scanning || !btOk) ? 'not-allowed' : 'pointer',
                background: 'var(--accent, #3b82f6)', color: '#fff', border: 'none',
                opacity: !btOk ? 0.45 : 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              }}
            >
              {scanning
                ? <><SpinIcon /> Scanning for printers…</>
                : <><BtIcon /> {printer ? 'Scan & Re-link Printer' : 'Scan & Link Printer'}</>}
            </button>

            {printer && (
              <>
                <button
                  onClick={handleTestPrint}
                  disabled={testing}
                  style={{
                    padding: '12px 20px', borderRadius: 10, fontSize: 14, fontWeight: 600,
                    cursor: testing ? 'not-allowed' : 'pointer',
                    background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-1)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  }}
                >
                  {testing ? <><SpinIcon dark /> Printing test page…</> : <><PrintIcon /> Print Test Page</>}
                </button>

                <button
                  onClick={handleRemove}
                  style={{
                    padding: '10px 20px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    background: 'transparent', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  }}
                >
                  Remove Printer
                </button>
              </>
            )}
          </div>

          {msg && (
            <div style={{
              marginTop: 14, padding: '10px 14px', borderRadius: 8, fontSize: 13,
              background: status === 'ok' ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
              border: `1px solid ${status === 'ok' ? 'rgba(16,185,129,0.25)' : 'rgba(239,68,68,0.25)'}`,
              color: status === 'ok' ? '#6ee7b7' : '#fca5a5',
            }}>
              {status === 'ok' ? '✓ ' : '✗ '}{msg}
            </div>
          )}

          <div style={{
            marginTop: 16, padding: '12px 14px', borderRadius: 8, fontSize: 12, lineHeight: 1.7,
            background: 'var(--surface-2, rgba(0,0,0,0.15))', color: 'var(--text-3)',
          }}>
            <strong style={{ color: 'var(--text-2)' }}>For BLE printers only.</strong> Turn on your Bluetooth printer, tap "Scan & Link", then select it from the popup list.
            Works with BLE (Bluetooth 4.0+) ESC/POS thermal printers. Requires Chrome or Edge.
          </div>
        </div>
      )}
    </div>
  );
}

function SpinIcon({ dark }) {
  return (
    <div style={{
      width: 14, height: 14, borderRadius: '50%', flexShrink: 0,
      border: `2px solid ${dark ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.3)'}`,
      borderTopColor: dark ? '#000' : '#fff',
      animation: 'spin 0.7s linear infinite',
    }} />
  );
}

function BtIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5" />
    </svg>
  );
}

function PrintIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 6 2 18 2 18 9" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </svg>
  );
}
