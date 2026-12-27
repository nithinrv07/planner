import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/baloo-thambi-2/600.css'
import '@fontsource/baloo-thambi-2/700.css'
import '@fontsource/mukta-malar/400.css'
import '@fontsource/mukta-malar/600.css'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
