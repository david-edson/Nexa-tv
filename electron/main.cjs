const { app, BrowserWindow, dialog } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

let apiServer

async function startBackend() {
  process.env.API_HOST = '127.0.0.1'
  process.env.PORT = '18787'
  process.env.NEXA_DATA_DIR = app.getPath('userData')

  const modulePath = path.resolve(__dirname, '../server/index.mjs')
  const { server, loadSessions } = await import(pathToFileURL(modulePath).href)
  apiServer = server
  loadSessions()

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(18787, '127.0.0.1', resolve)
  })

  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Não foi possível iniciar o backend local.')
  }
  return `http://127.0.0.1:${address.port}`
}

async function createWindow() {
  const url = await startBackend()
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 760,
    minHeight: 560,
    icon: path.resolve(__dirname, '../assets/icon.ico'),
    backgroundColor: '#080b12',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  await window.loadURL(url)
}

app.whenReady()
  .then(createWindow)
  .catch(error => {
    dialog.showErrorBox('NEXA TV', error instanceof Error ? error.message : String(error))
    app.quit()
  })

app.on('before-quit', () => apiServer?.close())
app.on('window-all-closed', () => app.quit())
