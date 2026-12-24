// Alerts: always the console and data/watcher.log; Telegram too if both settings are filled in.
import { appendFileSync, mkdirSync } from 'node:fs';

export type Notify = (text: string) => Promise<void>;

export function makeNotify(opts: { logFile?: string; telegramToken?: string; telegramChat?: string } = {}): Notify {
  return async (text: string) => {
    const line = new Date().toISOString() + ' ' + text;
    console.log(line);
    if (opts.logFile) {
      try {
        mkdirSync('data', { recursive: true });
        appendFileSync(opts.logFile, line + '\n');
      } catch {
        /* a log write must never crash the watcher */
      }
    }
    if (!opts.telegramToken || !opts.telegramChat) return;
    await fetch('https://api.telegram.org/bot' + opts.telegramToken + '/sendMessage', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: opts.telegramChat, text }),
    }).catch(() => undefined); // an alert must never crash the watcher
  };
}
