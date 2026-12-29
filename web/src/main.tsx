import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import './ui/app.css'
import App, {preloadShell} from './App'
import {startSession} from './data/session'
import {registerServiceWorker} from './data/update'

// Уже входившему оболочка нужна сразу; гостю — когда экран входа уже показан (к моменту входа она будет готова).
let returning = false
try { returning = !!localStorage.getItem('gym4:user') } catch { /* хранилище недоступно */ }
if (returning) preloadShell()
else window.addEventListener('load', () => setTimeout(preloadShell, 1500), {once: true})
void startSession()
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)

if (import.meta.env.PROD) registerServiceWorker()
