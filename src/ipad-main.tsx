import React from 'react'
import ReactDOM from 'react-dom/client'
import 'abortcontroller-polyfill/dist/abortcontroller-polyfill-only'
import 'url-polyfill'
import 'whatwg-fetch'
import App from './App'
import './styles.css'
import './legacy.css'
import './ipad.css'

document.documentElement.classList.add('nexa-ipad')

if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (milliseconds: number) => {
    const controller = new AbortController()
    window.setTimeout(() => controller.abort(), milliseconds)
    return controller.signal
  }
}

const rootElement = document.getElementById('root')!
const showStartupError = (detail: string) => {
  rootElement.textContent = `NEXA TV não iniciou neste Safari. ${detail}`
}

window.addEventListener('error', event => {
  if (event.error) showStartupError(event.message || 'Erro inesperado ao carregar a versão iPad.')
})

try {
  ReactDOM.createRoot(rootElement).render(<React.StrictMode><App ipadMode /></React.StrictMode>)
} catch (error) {
  showStartupError(error instanceof Error ? error.message : 'Este navegador não conseguiu iniciar a aplicação.')
}
