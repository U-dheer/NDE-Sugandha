import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './nde-dashboard.css'
import './modern-dashboard.css'
import App from './App.jsx'
import { startConnectivityMonitor } from './offline/connectivity'
import { installOfflineDevTools } from './offline/devTools'
import { applyOfflinePwaBranding } from './offline/repositories/branding.repo'

startConnectivityMonitor()
installOfflineDevTools()
applyOfflinePwaBranding().catch(() => {})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
