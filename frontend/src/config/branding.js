/** Central NDE branding defaults — fallback when API unavailable. */
export const DEFAULT_BRANDING = {
  legalName: 'Niolla Distributed Engine (NDE)',
  displayName: 'NDE',
  shortName: 'NDE',
  tagline: 'Niolla Distributed Engine',
  logoUrl: '/nde.png',
  faviconUrl: '/nde.png',
  primaryColor: '#1e4d8c',
  accentColor: '#f59e0b',
  address: {
    line1: 'Sri Lanka',
    line2: '',
    city: 'Colombo',
    province: '',
    postalCode: '',
    country: 'Sri Lanka',
    formatted: 'Sri Lanka, Colombo, Sri Lanka',
  },
  contact: {
    phonePrimary: '+94',
    phoneSecondary: '',
    email: 'info@niolla.com',
    website: '',
  },
  taxId: '',
  businessRegistration: '',
  invoiceFooterText: '',
  bankDetails: [],
  updatedAt: null,
};

/** @deprecated use DEFAULT_BRANDING */
export const BRANDING = DEFAULT_BRANDING;

export default DEFAULT_BRANDING;
