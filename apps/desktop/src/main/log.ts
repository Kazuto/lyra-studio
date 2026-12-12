// The log file, logs/main.log (the one before it kept as main.1.log): main's console, crashes, and the
// renderer's errors. "Report a problem…" sends its last lines along, after the user has seen them.
import { app } from 'electron';
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { format } from 'node:util';
import { PRODUCT_NAME } from '@lyra/core';
import { systemDescription } from './system-info';

export type LogLevel = 'info' | 'warn' | 'error';

const MAX_BYTES = 1024 * 1024;

/** An append-only log that starts over, keeping the previous file as .1.log, once it reaches `maxBytes`. */
export class LogFile {
  #size: number;

  constructor(
    readonly path: string,
    private readonly maxBytes = MAX_BYTES,
  ) {
    try {
      mkdirSync(dirname(path), { recursive: true });
    } catch {
      // Writing fails quietly then too.
    }

    this.#size = sizeOf(path);
  }

  get previousPath(): string {
    return this.path.replace(/\.log$/, '.1.log');
  }

  /** Written at once, so the lines before a crash are there. Never throws: a log must not break the app. */
  write(level: LogLevel, message: string, now = new Date()): void {
    const line = `${now.toISOString()} ${level.padEnd(5)} ${message}\n`;
    const bytes = Buffer.byteLength(line);

    try {
      if (this.#size > 0 && this.#size + bytes > this.maxBytes) {
        renameSync(this.path, this.previousPath);
        this.#size = 0;
      }

      appendFileSync(this.path, line);
      this.#size += bytes;
    } catch {
      // A full disk or a removed folder: the app goes on without its log.
    }
  }

  /** The last `count` lines, reaching into the previous file when this one has fewer. */
  tail(count: number): string[] {
    return [...linesOf(this.previousPath), ...linesOf(this.path)].slice(-count);
  }
}

function sizeOf(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

function linesOf(path: string): string[] {
  try {
    return readFileSync(path, 'utf8').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

let log: LogFile | null = null;

export function logFolder(): string {
  return app.getPath('logs');
}

export function writeLog(level: LogLevel, message: string): void {
  log?.write(level, message);
}

export function logTail(count: number): string[] {
  return log?.tail(count) ?? [];
}

/**
 * Starts the log, first thing in main so nothing before it is lost: what runs where, then everything
 * main writes to the console, uncaught exceptions and processes that died.
 */
export function initLog(): void {
  log = new LogFile(join(logFolder(), 'main.log'));
  const cpu = cpus();

  writeLog(
    'info',
    `${PRODUCT_NAME} ${app.getVersion()} on ${systemDescription()}; Electron ${process.versions.electron}; ` +
      `${cpu[0]?.model.trim() ?? 'unknown CPU'} × ${cpu.length}; ${Math.round(totalmem() / 2 ** 30)} GB RAM`,
  );

  for (const [method, level] of [
    ['log', 'info'],
    ['info', 'info'],
    ['warn', 'warn'],
    ['error', 'error'],
  ] as const) {
    const original = console[method].bind(console);

    console[method] = (...args: unknown[]) => {
      original(...args);
      writeLog(level, format(...args));
    };
  }

  // A monitor only watches: Electron still reports the exception as it would without one.
  process.on('uncaughtExceptionMonitor', (error, origin) =>
    writeLog('error', `${origin}: ${error.stack ?? String(error)}`),
  );
  app.on('render-process-gone', (_event, contents, details) => {
    if (details.reason !== 'clean-exit')
      writeLog(
        'error',
        `a window's renderer is gone (${details.reason}, exit code ${details.exitCode}): ${contents.getURL()}`,
      );
  });
  app.on('child-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit')
      writeLog(
        'error',
        `${details.name ?? details.type} is gone (${details.reason}, exit code ${details.exitCode})`,
      );
  });
  void app
    .whenReady()
    .then(() => app.getGPUInfo('basic'))
    .then((info) => {
      const hex = (n: number) => n.toString(16).padStart(4, '0');
      const gpus = ((info as { gpuDevice?: GpuDevice[] }).gpuDevice ?? []).map(
        (d) =>
          `${hex(d.vendorId)}:${hex(d.deviceId)}${d.driverVendor ? ` ${d.driverVendor}` : ''}` +
          `${d.driverVersion ? ` ${d.driverVersion}` : ''}${d.active ? ' (active)' : ''}`,
      );

      writeLog('info', `GPU ${gpus.join(', ') || 'unknown'}`);
    })
    .catch((error: unknown) => writeLog('warn', `GPU unknown: ${String(error)}`));
}

interface GpuDevice {
  vendorId: number;
  deviceId: number;
  active?: boolean;
  driverVendor?: string;
  driverVersion?: string;
}
