import React from 'react'
import ReactDOM from 'react-dom/client'
import 'abortcontroller-polyfill/dist/abortcontroller-polyfill-only'
import 'url-polyfill'
import 'whatwg-fetch'
import App from './App'
import './styles.css'
import './ipad.css'

document.documentElement.classList.add('nexa-ipad')

if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (milliseconds: number) => {
    const controller = new AbortController()
    window.setTimeout(() => controller.abort(), milliseconds)
    return controller.signal
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>
)
