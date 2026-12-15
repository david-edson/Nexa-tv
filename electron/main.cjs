const { app, BrowserWindow, dialog, Tray, Menu, nativeImage, screen, shell, ipcMain } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs')
const { autoUpdater } = require('electron-updater')

let apiServer
let mainWindow
let tray
let isQuitting = false

const isDevelopment = !app.isPacked
const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
}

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

function createSplashWindow() {
  const splash = new BrowserWindow({
    width: 480,
    height: 320,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    alwaysOnTop: true,
    center: true,
    skipTaskbar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  splash.loadFile(path.resolve(__dirname, '../dist/splash.html')).catch(() => {
    splash.loadURL('data:text/html,<html><body style="background:#080b12;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center;color:#28b4ff;font-family:sans-serif"><div style="font-size:48px;font-weight:800">NEXA TV</div><div style="margin-top:16px;font-size:14px;color:#8da3b8">Carregando...</div></div></body></html>')
  })
  return splash
}

function setupAutoUpdater() {
  if (isDevelopment) return

  autoUpdater.logger = require('electron-log')
  autoUpdater.logger.transports.file.level = 'info'
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    console.log('[AutoUpdater] Checking for update...')
    mainWindow?.webContents.send('update:status', { status: 'checking' })
  })

  autoUpdater.on('update-available', (info) => {
    console.log('[AutoUpdater] Update available:', info.version)
    mainWindow?.webContents.send('update:status', { 
      status: 'available', 
      version: info.version,
      releaseNotes: info.releaseNotes,
      releaseDate: info.releaseDate
    })
  })

  autoUpdater.on('update-not-available', (info) => {
    console.log('[AutoUpdater] No update available:', info.version)
    mainWindow?.webContents.send('update:status', { status: 'not-available', version: info.version })
  })

  autoUpdater.on('error', (err) => {
    console.error('[AutoUpdater] Error:', err)
    mainWindow?.webContents.send('update:status', { status: 'error', error: err.message })
  })

  autoUpdater.on('download-progress', (progress) => {
    mainWindow?.webContents.send('update:progress', progress)
  })

  autoUpdater.on('update-downloaded', (info) => {
    console.log('[AutoUpdater] Update downloaded:', info.version)
    mainWindow?.webContents.send('update:status', { 
      status: 'downloaded', 
      version: info.version,
      releaseNotes: info.releaseNotes
    })
  })

  ipcMain.handle('update:check', async () => {
    try {
      const result = await autoUpdater.checkForUpdates()
      return result?.updateInfo || { version: app.getVersion(), status: 'not-available' }
    } catch (err) {
      return { error: err.message }
    }
  })

  ipcMain.handle('update:download', async () => {
    try {
      await autoUpdater.downloadUpdate()
      return { success: true }
    } catch (err) {
      return { error: err.message }
    }
  })

  ipcMain.handle('update:install', () => {
    autoUpdater.quitAndInstall(false, true)
  })

  autoUpdater.checkForUpdatesAndNotify()
}

async function createMainWindow(splashWindow) {
  const url = await startBackend()
  
  const primaryDisplay = screen.getPrimaryDisplay()
  const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize
  
  const windowWidth = Math.min(1280, screenWidth - 100)
  const windowHeight = Math.min(800, screenHeight - 100)

  mainWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    minWidth: 760,
    minHeight: 560,
    x: Math.floor((screenWidth - windowWidth) / 2),
    y: Math.floor((screenHeight - windowHeight) / 2),
    icon: path.resolve(__dirname, '../assets/icon.ico'),
    backgroundColor: '#080b12',
    show: false,
    titleBarStyle: process.platform === 'win32' ? 'hidden' : 'default',
    titleBarOverlay: process.platform === 'win32' ? {
      color: '#080b12',
      symbolColor: '#eaf2fb',
      height: 36
    } : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.resolve(__dirname, 'preload.cjs')
    }
  })

  mainWindow.setMenuBarVisibility(false)

  await mainWindow.loadURL(url)

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close()
    }
    mainWindow.show()
    if (isDevelopment) {
      mainWindow.webContents.openDevTools({ mode: 'detach' })
    }
    
    setupAutoUpdater()
  })

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      mainWindow.hide()
      createTray()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  return mainWindow
}

function createTray() {
  if (tray) return
  
  const iconPath = path.resolve(__dirname, '../assets/icon.ico')
  let trayIcon = nativeImage.createFromPath(iconPath)
  trayIcon = trayIcon.resize({ width: 16, height: 16 })
  
  tray = new Tray(trayIcon)
  tray.setToolTip('NEXA TV')
  
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Mostrar NEXA TV', click: () => mainWindow?.show() },
    { type: 'separator' },
    { label: 'Sair', click: () => { isQuitting = true; app.quit() } }
  ])
  
  tray.setContextMenu(contextMenu)
  
  tray.on('double-click', () => mainWindow?.show())
}

function setupIpc() {
  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('app:platform', () => process.platform)
  ipcMain.handle('app:minimize', () => mainWindow?.minimize())
  ipcMain.handle('app:maximize', () => {
    if (mainWindow?.isMaximized()) mainWindow.unmaximize()
    else mainWindow?.maximize()
  })
  ipcMain.handle('app:close', () => { isQuitting = true; app.quit() })
  ipcMain.handle('app:open-external', (_, url) => shell.openExternal(url))
}

app.whenReady()
  .then(async () => {
    setupIpc()
    
    const splashWindow = createSplashWindow()
    await createMainWindow(splashWindow)
    
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow(null)
      else if (mainWindow) mainWindow.show()
    })
  })
  .catch(error => {
    dialog.showErrorBox('NEXA TV', error instanceof Error ? error.message : String(error))
    app.quit()
  })

app.on('before-quit', () => {
  isQuitting = true
  apiServer?.close()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})