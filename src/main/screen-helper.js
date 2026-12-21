// Talks to screen-helper.ps1, a hidden PowerShell process: is the game in front, and what text
// is in an image. One process for the whole session, restarted at most once a minute.
import { spawn } from 'node:child_process';
import { rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./screen-helper.ps1', import.meta.url));
const RESTART_EVERY_MS = 60_000;

/** An answer line, or null for anything else PowerShell may print. */
export function parseHelperLine(line) {
  const text = String(line ?? '').replace(/[\u0000-\u001f]/g, '').trim();
  if (!text.startsWith('{')) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function spawnPowerShell(script) {
  return spawn(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
  );
}

export class ScreenHelper {
  #opts;
  #proc = null;
  #ready = null;
  #startedAt = null;
  #nextId = 1;
  #pending = new Map();
  #ocrBusy = false;

  /**
   * @param {{tempFile:string, timeoutMs?:number, startTimeoutMs?:number, now?:() => number,
   *          spawnProcess?:() => import('node:child_process').ChildProcess}} options
   *   tempFile: where each image is written for the helper to read; deleted by stop()
   */
  constructor(options) {
    this.#opts = { timeoutMs: 5000, startTimeoutMs: 20_000, now: Date.now, ...options };
    this.#opts.spawnProcess ??= () => spawnPowerShell(SCRIPT);
  }

  /** Starts the helper unless it runs. One that died starts again only a minute after the last start. */
  start() {
    if (this.#ready) return this.#ready;
    const { now, spawnProcess, startTimeoutMs } = this.#opts;
    if (this.#startedAt !== null && now() - this.#startedAt < RESTART_EVERY_MS) {
      return Promise.reject(new Error('screen helper unavailable'));
    }
    this.#startedAt = now();
    let proc;
    try {
      proc = spawnProcess();
    } catch (e) {
      return Promise.reject(e);
    }
    this.#proc = proc;
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('screen helper did not start'));
        proc.kill();
      }, startTimeoutMs);
      proc.stdin.on('error', () => {}); // writing to a helper that just died
      createInterface({ input: proc.stdout }).on('line', (line) => {
        const msg = parseHelperLine(line);
        if (!msg) return;
        if (msg.ready) {
          clearTimeout(timer);
          resolve({ lang: msg.lang ?? null });
          return;
        }
        const waiting = this.#pending.get(msg.id);
        if (!waiting) return;
        this.#pending.delete(msg.id);
        clearTimeout(waiting.timer);
        if (msg.error) {
          waiting.reject(new Error(msg.error));
        } else {
          const { id, ...answer } = msg;
          waiting.resolve(answer);
        }
      });
      const gone = (error) => {
        clearTimeout(timer);
        reject(error);
        if (this.#proc !== proc) return;
        this.#proc = null;
        this.#ready = null;
        for (const waiting of this.#pending.values()) {
          clearTimeout(waiting.timer);
          waiting.reject(new Error('screen helper stopped'));
        }
        this.#pending.clear();
      };
      proc.on('exit', () => gone(new Error('screen helper stopped')));
      proc.on('error', (e) => gone(e));
    });
    ready.catch(() => {}); // callers get the error; an unawaited start must not end the app
    this.#ready = ready;
    return ready;
  }

  async #request(body) {
    await this.start();
    const proc = this.#proc;
    if (!proc) throw new Error('screen helper stopped');
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('screen helper timeout'));
        proc.kill(); // a stuck helper is replaced, at most once a minute
      }, this.#opts.timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      proc.stdin.write(`${JSON.stringify({ id, ...body })}\n`);
    });
  }

  /** @returns {Promise<{isGame:boolean, x?:number, y?:number, w?:number, h?:number}>} */
  game() {
    return this.#request({ cmd: 'game' });
  }

  /**
   * Text in a grey image, one byte per pixel. `scale` enlarges the image before reading; the
   * boxes come back in the image's own pixels.
   * @returns {Promise<{lines:Array<{text:string, words:Array<[string, number, number, number, number]>}>, ms:number}>}
   */
  async ocr(gray, width, height, { scale = 1 } = {}) {
    if (this.#ocrBusy) throw new Error('screen helper busy');
    this.#ocrBusy = true;
    try {
      await writeFile(this.#opts.tempFile, gray);
      return await this.#request({ cmd: 'ocr', file: this.#opts.tempFile, w: width, h: height, scale });
    } finally {
      this.#ocrBusy = false;
    }
  }

  /** Ends the helper and deletes the image file. A later start() is allowed at once. */
  async stop() {
    const proc = this.#proc;
    this.#proc = null;
    this.#ready = null;
    this.#startedAt = null;
    if (proc) {
      proc.stdin.end();
      proc.kill();
    }
    await rm(this.#opts.tempFile, { force: true }).catch(() => {});
  }
}
