import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import './ui/app.css'
import App from './App'
import {startSession} from './data/session'

void startSession()
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}
