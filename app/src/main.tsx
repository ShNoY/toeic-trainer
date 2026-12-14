import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { takeRedirect } from './lib/cloud'
import { startUpdates } from './lib/update'

// before the router reads the hash: it may hold Google's sign-in answer
takeRedirect()
startUpdates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
