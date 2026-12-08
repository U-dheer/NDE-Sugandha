import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { repApi } from '../services/day7';

const TABS = [
  { key: 'mrp', label: 'MRP' },
  { key: 'category', label: 'Default Category Price' },
];

function fmtMoney(n) {
  return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function RepPriceList() {
  const [tab, setTab] = useState('mrp');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const params = { type: tab };
    if (tab === 'category' && categoryId) params.categoryId = categoryId;

    repApi.priceList(params)
      .then((res) => {
        const data = res.data || {};
        setProducts(data.products || []);
        if (tab === 'category') {
          setCategories(data.categories || []);
          if (!categoryId && data.categoryId) setCategoryId(String(data.categoryId));
        }
      })
      .catch((err) => {
        setProducts([]);
        setError(err.response?.data?.message || 'Failed to load price list');
      })
      .finally(() => setLoading(false));
  }, [tab, categoryId]);

  const selectedCategory = categories.find((c) => String(c.id) === String(categoryId));

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      (p.sku || '').toLowerCase().includes(q)
      || (p.name || '').toLowerCase().includes(q)
    );
  }, [products, search]);

  const handlePrint = () => window.print();

  return (
    <Layout title="Price List">
      <div className="rep-price-list">
        <div className="rep-price-list-toolbar no-print">
          <Link to="/" className="btn btn-ghost btn-sm">← Dashboard</Link>
          <div style={{ flex: 1 }} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={handlePrint}>
            Print
          </button>
        </div>

        <div className="dashboard-card rep-price-list-card">
          <div className="dashboard-card-head rep-price-list-head">
            <div>
              <h3>Price List</h3>
              <p>Product MRP and category billing prices</p>
            </div>
          </div>

          <div className="rep-price-list-tabs no-print">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                className={`rep-price-list-tab${tab === t.key ? ' is-active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'category' && (
            <div className="rep-price-list-filters no-print">
              <label>
                <span>Customer category</span>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  disabled={loading || categories.length === 0}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.default_discount_percent}% default discount)
                    </option>
                  ))}
                </select>
              </label>
              {selectedCategory && (
                <div className="rep-price-list-hint">
                  Billing prices for <strong>{selectedCategory.name}</strong> outlets
                </div>
              )}
            </div>
          )}

          <div className="rep-price-list-search no-print">
            <input
              type="search"
              placeholder="Search SKU or product name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="rep-price-list-print-head print-only">
            <h1>Price List — {tab === 'mrp' ? 'MRP' : 'Default Category Price'}</h1>
            {tab === 'category' && selectedCategory && (
              <p>{selectedCategory.name} · {selectedCategory.default_discount_percent}% default discount</p>
            )}
            <p>{new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
          </div>

          {error && <div className="alert alert-danger">{error}</div>}

          {loading ? (
            <div className="rep-price-list-empty">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="rep-price-list-empty">No products found.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table rep-price-list-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>SKU</th>
                    <th>Product</th>
                    <th>Case</th>
                    {tab === 'mrp' ? (
                      <th style={{ textAlign: 'right' }}>MRP</th>
                    ) : (
                      <>
                        <th style={{ textAlign: 'right' }}>MRP</th>
                        <th style={{ textAlign: 'right' }}>Billing Price</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p, i) => (
                    <tr key={p.id}>
                      <td>{i + 1}</td>
                      <td><code>{p.sku || '—'}</code></td>
                      <td>{p.name}</td>
                      <td>{p.case_size || '—'}</td>
                      {tab === 'mrp' ? (
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtMoney(p.mrp)}</td>
                      ) : (
                        <>
                          <td style={{ textAlign: 'right' }}>{fmtMoney(p.mrp)}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtMoney(p.billing_price)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && rows.length > 0 && (
            <div className="rep-price-list-foot">
              {rows.length} product{rows.length === 1 ? '' : 's'}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
