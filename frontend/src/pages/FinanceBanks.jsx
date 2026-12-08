import { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { financeApi } from '../services/finance';
import { useToast } from '../components/Toast';

export default function FinanceBanks() {
  const toast = useToast();
  const [banks, setBanks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [form, setForm] = useState({ name: '', accountNumber: '', branch: '' });
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeApi.listBanks({ activeOnly: showInactive ? 'false' : 'true' });
      setBanks(res.data.banks || []);
    } catch {
      toast('Failed to load banks', 'error');
    } finally {
      setLoading(false);
    }
  }, [showInactive]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  function resetForm() {
    setForm({ name: '', accountNumber: '', branch: '' });
    setEditId(null);
  }

  function startEdit(b) {
    setEditId(b.id);
    setForm({ name: b.name, accountNumber: b.account_number || '', branch: b.branch || '' });
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      if (editId) {
        await financeApi.updateBank(editId, {
          name: form.name.trim(),
          accountNumber: form.accountNumber.trim() || null,
          branch: form.branch.trim() || null,
        });
        toast('Bank updated');
      } else {
        await financeApi.createBank({
          name: form.name.trim(),
          accountNumber: form.accountNumber.trim() || null,
          branch: form.branch.trim() || null,
        });
        toast('Bank added');
      }
      resetForm();
      load();
    } catch (ex) {
      toast(ex.response?.data?.message || 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(b) {
    try {
      await financeApi.updateBank(b.id, { isActive: !b.is_active });
      toast(b.is_active ? 'Bank deactivated' : 'Bank activated');
      load();
    } catch (ex) {
      toast(ex.response?.data?.message || 'Update failed', 'error');
    }
  }

  return (
    <Layout title="Bank Accounts">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Bank Accounts</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>Company bank accounts for deposit slips</p>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-2)' }}>
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
          Show inactive
        </label>
      </div>

      <div className="card" style={{ marginBottom: 16, padding: '16px 18px' }}>
        <form onSubmit={handleSave}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="form-group" style={{ marginBottom: 0, flex: 1, minWidth: 160 }}>
              <label className="form-label">Bank Name *</label>
              <input className="form-input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
              <label className="form-label">Account #</label>
              <input className="form-input" value={form.accountNumber} onChange={e => setForm(f => ({ ...f, accountNumber: e.target.value }))} />
            </div>
            <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
              <label className="form-label">Branch</label>
              <input className="form-input" value={form.branch} onChange={e => setForm(f => ({ ...f, branch: e.target.value }))} />
            </div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {editId ? 'Update' : 'Add Bank'}
            </button>
            {editId && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm}>Cancel</button>
            )}
          </div>
        </form>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Bank</th>
                <th>Account #</th>
                <th>Branch</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} className="table-empty">Loading…</td></tr>
              ) : banks.length === 0 ? (
                <tr><td colSpan={5} className="table-empty">No bank accounts</td></tr>
              ) : banks.map(b => (
                <tr key={b.id}>
                  <td className="text-strong">{b.name}</td>
                  <td className="mono">{b.account_number || '—'}</td>
                  <td>{b.branch || '—'}</td>
                  <td>
                    <span className={`badge ${b.is_active ? 'badge-success' : 'badge-neutral'}`}>
                      {b.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => startEdit(b)}>Edit</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleActive(b)}>
                        {b.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
