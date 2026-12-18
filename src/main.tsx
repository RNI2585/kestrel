import React from 'react'
import ReactDOM from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import './styles.css'
import './nexus-theme.css'
import './auth.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)

// Installed web copies keep working offline. Left off in dev so a reload always
// shows the code you are editing, and off in the Android/iOS shell because the
// app already ships its assets inside the binary.
if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // offline support is a bonus; the terminal runs without it
    })
  })
}
