/**
 * Проверка документации в отдельном потоке: обход дерева и `git log` не
 * занимают цикл событий хоста, поэтому интерфейс и сессии не замирают, пока
 * идёт проверка большого проекта.
 */

import { parentPort, workerData } from 'node:worker_threads'
import { runChecks } from './checks.js'

try {
  parentPort.postMessage({ ok: true, report: runChecks(workerData.root, workerData.options) })
} catch (error) {
  parentPort.postMessage({ ok: false, error: String((error && error.message) || error) })
}
