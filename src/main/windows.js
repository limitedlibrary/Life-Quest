'use strict';

const path = require('path');
const { BrowserWindow, screen } = require('electron');

const WIDGET_MIN_WIDTH = 220;
const WIDGET_MIN_HEIGHT = 260;

let widgetWindow = null;
let mainWindow = null;
let config = { preloadPath: null, getSettings: () => ({}) };

function init(cfg) {
  config = { ...config, ...cfg };
}

// レンダラー側の console.error をメインプロセスのログにも転送する（起動時の不具合調査用）。
function wireConsoleForwarding(win, label) {
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) {
      console.error(`[renderer:${label}] ${message}`);
    }
  });
}

function clampToVisibleArea(bounds) {
  const display = screen.getPrimaryDisplay();
  const { x, y, width, height } = display.workArea;
  const result = { ...bounds };
  if (typeof result.x !== 'number' || result.x < x || result.x > x + width) {
    result.x = x + width - (bounds.width || 260) - 20;
  }
  if (typeof result.y !== 'number' || result.y < y || result.y > y + height) {
    result.y = y + 40;
  }
  return result;
}

function createWidgetWindow() {
  const settings = config.getSettings();
  const savedBounds = settings.widgetBounds || {};
  const width = savedBounds.width || 260;
  const height = savedBounds.height || 380;
  const position = clampToVisibleArea({ x: savedBounds.x, y: savedBounds.y, width, height });

  widgetWindow = new BrowserWindow({
    width,
    height,
    x: position.x,
    y: position.y,
    minWidth: WIDGET_MIN_WIDTH,
    minHeight: WIDGET_MIN_HEIGHT,
    frame: false,
    transparent: false,
    resizable: true,
    alwaysOnTop: settings.widgetAlwaysOnTop !== false,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#14151f',
    webPreferences: {
      preload: config.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  widgetWindow.loadFile(path.join(__dirname, '..', 'renderer', 'widget', 'widget.html'));
  widgetWindow.once('ready-to-show', () => widgetWindow.show());
  wireConsoleForwarding(widgetWindow, 'widget');

  widgetWindow.on('close', (e) => {
    if (!global.__lifeQuestQuitting) {
      e.preventDefault();
      widgetWindow.hide();
    }
  });

  let saveTimer = null;
  const scheduleBoundsSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!widgetWindow || widgetWindow.isDestroyed()) return;
      if (config.onBoundsChange) config.onBoundsChange(widgetWindow.getBounds());
    }, 400);
  };
  widgetWindow.on('moved', scheduleBoundsSave);
  widgetWindow.on('resize', scheduleBoundsSave);

  return widgetWindow;
}

function openMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  }

  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: '#0e0f17',
    show: false,
    webPreferences: {
      preload: config.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'main', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  wireConsoleForwarding(mainWindow, 'main');

  mainWindow.on('close', (e) => {
    if (!global.__lifeQuestQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  return mainWindow;
}

function getWidgetWindow() {
  return widgetWindow;
}

function getMainWindow() {
  return mainWindow;
}

function toggleWidgetVisibility() {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  if (widgetWindow.isVisible()) widgetWindow.hide();
  else widgetWindow.show();
}

function getAllWindows() {
  return [widgetWindow, mainWindow].filter((w) => w && !w.isDestroyed());
}

function broadcast(channel, payload) {
  for (const win of getAllWindows()) {
    win.webContents.send(channel, payload);
  }
}

module.exports = {
  init,
  createWidgetWindow,
  openMainWindow,
  getWidgetWindow,
  getMainWindow,
  toggleWidgetVisibility,
  getAllWindows,
  broadcast,
};
