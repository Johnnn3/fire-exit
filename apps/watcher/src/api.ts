// The watcher's small HTTP API, used by the web app and the demo script.
//   POST   /exits          store a signed exit (after strict checks)
//   GET    /exits?owner=G  a lender's exits and their status (never the entry itself)
//   DELETE /exits/:id      disarm: mark the exit removed. Body { expires, signature }: the lender's SEP-53
//                          signature over "fire-exit:disarm:<id>:<expires>" (core/disarm.ts); each one works once
// Every request must be addressed to 127.0.0.1:<port> or localhost:<port> (Host header), or it gets 403.
//   GET    /status         triggers, warm flag, pools, prices, counts
//   POST   /demo/fire      DEMO_MODE=1 only: fire now for a pool
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { StrKey } from '@stellar/stellar-sdk';
import { entryFromB64, entryToB64, validateEntry, InvalidEntry, RUNGS, checkDisarm, type Rung } from '@fire-exit/core';
import { toPublic } from '@fire-exit/core/node';
import type { Engine } from './engine.js';

export const MAX_EXITS_PER_OWNER = 10;
export const ALLOWED_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const isAuthError = (s: string) => /Error\(Auth/i.test(s);

export function createApi(engine: Engine) {
  const { store, chain, pools, demoMode } = engine.o;
  const app = express();
  app.disable('x-powered-by');
  /** disarm signatures already used -> their expiry (unix s); kept until they expire, so none works twice */
  const usedDisarm = new Map<string, number>();
  // DNS-rebinding guard: a page on another site can make its own domain name point at 127.0.0.1, but its
  // requests still carry that name in the Host header. Answer only requests addressed to this computer.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const port = req.socket.localPort;
    const host = String(req.headers.host ?? '').toLowerCase();
    if (host === '127.0.0.1:' + port || host === 'localhost:' + port) return next();
    res.status(403).json({ error: 'forbidden: this watcher only answers requests addressed to 127.0.0.1:' + port + ' or localhost:' + port });
  });
  app.use(cors({ origin: ALLOWED_ORIGINS }));
  app.use(express.json({ limit: '20kb' }));

  app.post('/exits', async (req: Request, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const owner = String(b.owner ?? '');
    const rung = String(b.rung ?? '') as Rung;
    if (!StrKey.isValidEd25519PublicKey(owner)) throw new HttpError(400, 'owner must be a G... address');
    if (!RUNGS.includes(rung)) throw new HttpError(400, 'rung must be one of ' + RUNGS.join(', '));
    if (typeof b.entry !== 'string' || !b.entry) throw new HttpError(400, 'entry (base64) is required');

    let entry;
    try {
      entry = entryFromB64(b.entry);
    } catch {
      throw new HttpError(400, 'entry is not a valid base64 authorisation entry');
    }
    const nowLedger = await chain.latestLedger();
    let v;
    try {
      v = validateEntry(entry, { owner, pools, nowLedger, asset: typeof b.asset === 'string' ? b.asset : undefined });
    } catch (e) {
      if (e instanceof InvalidEntry) throw new HttpError(400, 'rejected: ' + e.message);
      throw e;
    }
    if (typeof b.poolId === 'string' && b.poolId !== v.poolId) throw new HttpError(400, 'poolId does not match the entry');

    const canonical = entryToB64(entry);
    if (store.all().some((x) => x.entry === canonical)) throw new HttpError(409, 'this exact entry is already stored');
    const live = store.byOwner(owner).filter((x) => x.status === 'armed');
    if (live.length >= MAX_EXITS_PER_OWNER) throw new HttpError(429, 'too many armed exits for this owner');
    if (await chain.hasLoan(v.poolId, owner)) throw new HttpError(400, 'Fire Exit is for lenders without loans (supply positions only)');

    const dry = await chain.dryRun(entry);
    if (dry && isAuthError(dry)) throw new HttpError(400, 'dry run failed authorisation: ' + dry.slice(0, 200));

    const row = store.add({
      owner, poolId: v.poolId, asset: v.asset, kind: v.kind, rung, amount: v.amount.toString(),
      entry: canonical, expiresAtLedger: v.expiresAtLedger,
      note: dry ? 'dry run warning: ' + dry.replace(/\s+/g, ' ').slice(0, 160) : undefined,
    });
    res.status(201).json(toPublic(row));
  });

  app.get('/exits', (req: Request, res: Response) => {
    const owner = String(req.query.owner ?? '');
    if (!StrKey.isValidEd25519PublicKey(owner)) throw new HttpError(400, 'owner must be a G... address');
    res.json(store.byOwner(owner).map(toPublic));
  });

  app.delete('/exits/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const ex = store.get(id);
    if (!ex) throw new HttpError(404, 'no such exit');
    const c = checkDisarm(ex.owner, id, req.body);
    if (!c.ok) throw new HttpError(401, c.error);
    const now = Math.floor(Date.now() / 1000);
    for (const [s, exp] of usedDisarm) if (exp < now) usedDisarm.delete(s);
    if (usedDisarm.has(c.signature)) throw new HttpError(409, 'this disarm signature was already used');
    if (ex.status !== 'armed') throw new HttpError(409, 'exit is ' + ex.status + ', not armed');
    usedDisarm.set(c.signature, c.expires);
    res.json(toPublic(store.update(id, { status: 'removed', note: 'disarmed by the lender' })!));
  });

  app.get('/status', (_req: Request, res: Response) => {
    res.json({
      network: 'testnet',
      feePayer: engine.o.feePayer,
      demoMode,
      warm: engine.warm,
      ticks: engine.ticks,
      lastTick: engine.lastTick,
      lastError: engine.lastError,
      ledger: engine.ledger,
      armed: store.armed().length,
      pools: pools.map((poolId) => {
        const pt = engine.triggers.forPool(poolId);
        const last = pt.feed.last;
        return {
          poolId,
          name: last?.snapshot.name,
          status: last?.snapshot.status,
          statusName: last?.snapshot.statusName,
          prices: last?.prices,
          reserves: last?.snapshot.reserves,
          armed: store.armed(poolId).length,
          triggers: pt.triggers.map((t) => ({ name: t.name, warm: t.warm })),
        };
      }),
      fires: engine.fires.slice(-10),
    });
  });

  if (demoMode) {
    app.post('/demo/fire', async (req: Request, res: Response) => {
      const poolId = String((req.body ?? {}).poolId ?? '');
      if (!pools.includes(poolId)) throw new HttpError(400, 'unknown pool');
      await engine.o.notify('DEMO: forced trigger on ' + poolId.slice(0, 6));
      res.json(await engine.fireNow(poolId, 'demo-forced', 'forced by POST /demo/fire (DEMO_MODE=1)'));
    });
  }

  // Errors: a plain message, never a stack trace.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.too.large') return res.status(413).json({ error: 'body too large' });
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'body is not valid JSON' });
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}
