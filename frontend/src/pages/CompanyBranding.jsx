import { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import CompanyLogo from '../components/CompanyLogo';
import { useToast } from '../components/Toast';
import { useBranding } from '../context/BrandingContext';
import { DEFAULT_BRANDING } from '../config/branding';
import { patchBranding, uploadBrandingLogo } from '../services/brandingApi';

const emptyBank = { bank_name: '', branch: '', account_name: '', account_number: '', swift: '' };

const COUNTRIES = ['Sri Lanka', 'India', 'Malaysia', 'Singapore', 'United Arab Emirates', 'United Kingdom'];

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };

const SectionIcon = {
  identity: () => (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  ),
  logo: () => (
    <svg viewBox="0 0 24 24" {...stroke}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <path d="M21 15l-5-5L5 21" />
    </svg>
  ),
  contact: () => (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" />
    </svg>
  ),
  address: () => (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  ),
  tax: () => (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  ),
  theme: () => (
    <svg viewBox="0 0 24 24" {...stroke}>
      <circle cx="13.5" cy="6.5" r="2.5" />
      <circle cx="17.5" cy="10.5" r="2.5" />
      <circle cx="8.5" cy="7.5" r="2.5" />
      <circle cx="6.5" cy="12.5" r="2.5" />
      <path d="M12 22c4.418 0 8-3.582 8-8 0-1.657-.504-3.198-1.366-4.477" />
    </svg>
  ),
  invoice: () => (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M4 4h16v16H4z" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </svg>
  ),
};

function FieldLabel({ children, required }) {
  return (
    <span className="branding-field-label">
      {children}
      {required && <span className="branding-required"> *</span>}
    </span>
  );
}

function SectionHeader({ icon, title }) {
  const Icon = SectionIcon[icon];
  return (
    <div className="branding-section-header">
      <span className="branding-section-icon"><Icon /></span>
      <h2 className="branding-section-title">{title}</h2>
    </div>
  );
}

function brandingToForm(b) {
  return {
    legalName: b.legalName || '',
    displayName: b.displayName || '',
    shortName: b.shortName || '',
    tagline: b.tagline || '',
    primaryColor: b.primaryColor || DEFAULT_BRANDING.primaryColor,
    accentColor: b.accentColor || DEFAULT_BRANDING.accentColor,
    addressLine1: b.address?.line1 || '',
    addressLine2: b.address?.line2 || '',
    city: b.address?.city || '',
    province: b.address?.province || '',
    postalCode: b.address?.postalCode || '',
    country: b.address?.country || 'Sri Lanka',
    phonePrimary: b.contact?.phonePrimary || '',
    phoneSecondary: b.contact?.phoneSecondary || '',
    email: b.contact?.email || '',
    website: b.contact?.website || '',
    taxId: b.taxId || '',
    businessRegistration: b.businessRegistration || '',
    invoiceFooterText: b.invoiceFooterText || '',
    bankDetails: Array.isArray(b.bankDetails) && b.bankDetails.length
      ? b.bankDetails.map((row) => ({ ...emptyBank, ...row }))
      : [{ ...emptyBank }],
  };
}

export default function CompanyBranding() {
  const { branding, refreshBranding } = useBranding();
  const toast = useToast();
  const [form, setForm] = useState(() => brandingToForm(branding));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);

  useEffect(() => {
    setForm(brandingToForm(branding));
    setDirty(false);
  }, [branding]);

  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const setField = useCallback((key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  }, []);

  const setBankField = useCallback((index, key, value) => {
    setForm((prev) => {
      const bankDetails = prev.bankDetails.map((row, i) => (
        i === index ? { ...row, [key]: value } : row
      ));
      return { ...prev, bankDetails };
    });
    setDirty(true);
  }, []);

  const addBank = useCallback(() => {
    setForm((prev) => ({ ...prev, bankDetails: [...prev.bankDetails, { ...emptyBank }] }));
    setDirty(true);
  }, []);

  const handleLogoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
    setDirty(true);
  };

  const handleReset = async () => {
    if (!window.confirm('Reset all fields to NDE defaults? This does not save until you click Save.')) return;
    setForm(brandingToForm(DEFAULT_BRANDING));
    setLogoFile(null);
    setLogoPreview(null);
    setDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const { bankDetails, ...rest } = form;
      const cleanedBanks = bankDetails.filter((b) => b.bank_name || b.account_number);
      await patchBranding({ ...rest, bankDetails: cleanedBanks });
      if (logoFile) {
        await uploadBrandingLogo(logoFile);
      }
      await refreshBranding();
      setLogoFile(null);
      setLogoPreview(null);
      setDirty(false);
      toast.success('Company branding saved');
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout title="Company Branding">
      <div className="company-branding-page">
        <div className="page-header">
          <div>
            <h1 className="page-title">Company Branding</h1>
            <p className="page-subtitle">Configure distributor identity for this instance</p>
          </div>
          <div className="page-header-actions">
            <button type="button" className="btn btn-secondary" onClick={handleReset} disabled={saving}>Reset</button>
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>

        <div className="card">
          <SectionHeader icon="identity" title="Identity" />
          <div className="form-grid form-grid-4">
            <label className="form-field">
              <FieldLabel required>Legal name</FieldLabel>
              <input value={form.legalName} onChange={(e) => setField('legalName', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel required>Display name</FieldLabel>
              <input value={form.displayName} onChange={(e) => setField('displayName', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel required>Short name (receipts)</FieldLabel>
              <input value={form.shortName} onChange={(e) => setField('shortName', e.target.value)} maxLength={40} />
            </label>
            <label className="form-field">
              <FieldLabel>Tagline</FieldLabel>
              <input value={form.tagline} onChange={(e) => setField('tagline', e.target.value)} />
            </label>
          </div>
        </div>

        <div className="card">
          <SectionHeader icon="logo" title="Logo" />
          <div className="branding-logo-row">
            <div className="branding-logo-slot">
              <FieldLabel>Current logo</FieldLabel>
              <div className="branding-logo-preview-box">
                {logoPreview ? (
                  <img src={logoPreview} alt="Logo preview" />
                ) : (
                  <CompanyLogo size={52} variant="login" />
                )}
              </div>
            </div>
            <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
              Choose file
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={handleLogoChange} />
            </label>
          </div>
          <p className="branding-logo-hint">PNG, JPG, or WebP — max 2 MB</p>
        </div>

        <div className="card">
          <SectionHeader icon="contact" title="Contact" />
          <div className="form-grid form-grid-4">
            <label className="form-field">
              <FieldLabel required>Phone primary</FieldLabel>
              <div className="branding-phone-wrap">
                <span className="branding-phone-prefix" aria-hidden="true">🇱🇰 +94</span>
                <input value={form.phonePrimary} onChange={(e) => setField('phonePrimary', e.target.value)} />
              </div>
            </label>
            <label className="form-field">
              <FieldLabel>Phone secondary</FieldLabel>
              <input value={form.phoneSecondary} onChange={(e) => setField('phoneSecondary', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel required>Email</FieldLabel>
              <input type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel>Website</FieldLabel>
              <input value={form.website} onChange={(e) => setField('website', e.target.value)} />
            </label>
          </div>
        </div>

        <div className="card">
          <SectionHeader icon="address" title="Address" />
          <div className="form-grid form-grid-3">
            <label className="form-field">
              <FieldLabel required>Line 1</FieldLabel>
              <input value={form.addressLine1} onChange={(e) => setField('addressLine1', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel>Line 2</FieldLabel>
              <input value={form.addressLine2} onChange={(e) => setField('addressLine2', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel required>City</FieldLabel>
              <input value={form.city} onChange={(e) => setField('city', e.target.value)} />
            </label>
          </div>
          <div className="form-grid">
            <label className="form-field">
              <FieldLabel>Province</FieldLabel>
              <input value={form.province} onChange={(e) => setField('province', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel>Postal code</FieldLabel>
              <input value={form.postalCode} onChange={(e) => setField('postalCode', e.target.value)} />
            </label>
          </div>
          <div className="form-grid">
            <label className="form-field">
              <FieldLabel required>Country</FieldLabel>
              <select value={form.country} onChange={(e) => setField('country', e.target.value)}>
                {COUNTRIES.map((c) => (
                  <option key={c} value={c}>{c === 'Sri Lanka' ? '🇱🇰 ' : ''}{c}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="card">
          <SectionHeader icon="tax" title="Tax & registration" />
          <div className="form-grid">
            <label className="form-field">
              <FieldLabel>Tax / VAT ID</FieldLabel>
              <input value={form.taxId} onChange={(e) => setField('taxId', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel>Business registration</FieldLabel>
              <input value={form.businessRegistration} onChange={(e) => setField('businessRegistration', e.target.value)} />
            </label>
          </div>
        </div>

        <div className="card">
          <SectionHeader icon="theme" title="Theme" />
          <div className="form-grid">
            <label className="form-field">
              <FieldLabel>Primary color</FieldLabel>
              <input type="color" value={form.primaryColor} onChange={(e) => setField('primaryColor', e.target.value)} />
            </label>
            <label className="form-field">
              <FieldLabel>Accent color</FieldLabel>
              <input type="color" value={form.accentColor} onChange={(e) => setField('accentColor', e.target.value)} />
            </label>
          </div>
          <div
            className="branding-theme-preview"
            style={{
              background: `linear-gradient(135deg, ${form.primaryColor}, ${form.accentColor})`,
              color: '#fff',
            }}
          >
            <CompanyLogo size={36} variant="login" />
            <div style={{ fontWeight: 700, marginTop: 10 }}>{form.displayName || 'Company'}</div>
            <div style={{ fontSize: 13, opacity: 0.9, marginTop: 4 }}>{form.tagline || 'Tagline preview'}</div>
          </div>
        </div>

        <div className="card">
          <SectionHeader icon="invoice" title="Invoice footer" />
          <label className="form-field form-field-full">
            <FieldLabel>Footer text</FieldLabel>
            <textarea rows={3} value={form.invoiceFooterText} onChange={(e) => setField('invoiceFooterText', e.target.value)} />
          </label>
          <div className="branding-banks">
            <div className="branding-banks-header">
              <strong>Bank accounts</strong>
              <button type="button" className="btn btn-sm btn-secondary" onClick={addBank}>+ Add bank</button>
            </div>
            {form.bankDetails.map((bank, index) => (
              <div key={index} className="branding-bank-block">
                <div className="form-grid form-grid-4">
                  <label className="form-field">
                    <FieldLabel>Bank</FieldLabel>
                    <input value={bank.bank_name} onChange={(e) => setBankField(index, 'bank_name', e.target.value)} />
                  </label>
                  <label className="form-field">
                    <FieldLabel>Branch</FieldLabel>
                    <input value={bank.branch} onChange={(e) => setBankField(index, 'branch', e.target.value)} />
                  </label>
                  <label className="form-field">
                    <FieldLabel>Account name</FieldLabel>
                    <input value={bank.account_name} onChange={(e) => setBankField(index, 'account_name', e.target.value)} />
                  </label>
                  <label className="form-field">
                    <FieldLabel>Account number</FieldLabel>
                    <input value={bank.account_number} onChange={(e) => setBankField(index, 'account_number', e.target.value)} />
                  </label>
                  <label className="form-field">
                    <FieldLabel>SWIFT</FieldLabel>
                    <input value={bank.swift} onChange={(e) => setBankField(index, 'swift', e.target.value)} />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="branding-footer-note">
          Powered by Niolla Distributed Engine (NDE)
        </p>
      </div>
    </Layout>
  );
}
