import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
import './visual-editor.css';

const isCapacitorLocalhost =
  window.location.protocol === 'https:' && window.location.hostname === 'localhost'

if ('serviceWorker' in navigator && window.isSecureContext && !isCapacitorLocalhost) {
  navigator.serviceWorker.register('./service-worker.js').catch(error => {
    console.error('Não foi possível registrar o service worker do NEXA TV:', error)
  })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>
)