import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import './ui/app.css'
import App from './App'
import {startSession} from './data/session'
import {registerServiceWorker} from './data/update'

void startSession()
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)

if (import.meta.env.PROD) registerServiceWorker()
