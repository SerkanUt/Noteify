import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const loadApp = import.meta.env.VITE_PUBLIC_SITE === 'true' ? () => import('./PublicApp.jsx') : () => import('./App.jsx')

loadApp().then(({ default: App }) => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
