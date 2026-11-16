import { ipcMain } from 'electron'
import type { AccountManager } from '../AccountManager.js'
import { listChecks, runCheck } from '../services/Diagnostics.js'

// Диагностика: список проверок и запуск одной. Порядок и «всё сразу» решает окно
export function registerDiagnosticsHandlers(accountManager: AccountManager) {
  ipcMain.handle('diag:list', () => listChecks())
  ipcMain.handle('diag:run', (_, id: string) => runCheck(accountManager, String(id)))
}
