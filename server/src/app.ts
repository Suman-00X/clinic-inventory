import cookieParser from 'cookie-parser';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { ZodError } from 'zod';
import { alertsRouter } from './alerts.ts';
import { authRouter, usersRouter } from './auth.ts';
import { billsRouter } from './bills.ts';
import { dashboardRouter } from './dashboard.ts';
import { entriesRouter } from './entries.ts';
import { HttpError } from './lib.ts';
import { mastersRouter } from './masters.ts';
import { proofsRouter } from './proofs.ts';
import { requestTiming } from './timing.ts';

export const app = express();
app.disable('x-powered-by');
app.use('/api', requestTiming);
app.use(helmet());
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/api/health', (_req, res) => void res.json({ ok: true }));
app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/entries', entriesRouter);
app.use('/api/bills', billsRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/proofs', proofsRouter);
app.use('/api', dashboardRouter);
app.use('/api', mastersRouter);
app.use((_req, _res, next) => next(new HttpError(404, 'Not found')));

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  const send = (status: number, error: string) => void res.status(status).json({ error });
  if (err instanceof HttpError) return send(err.status, err.message);
  if (err instanceof ZodError) {
    const i = err.issues[0];
    return send(400, i.message.startsWith('Invalid') ? `Check the ${String(i.path.at(-1) ?? 'form')} field` : i.message);
  }
  if (err instanceof multer.MulterError) return send(400, err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 4 MB' : 'Upload failed');
  if (err?.code === '23503') return send(409, "This is used in transactions, so it can't be deleted. Edit it and untick Active to hide it instead.");
  if (err?.code === '23505') return send(409, 'That name is already in use');
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') return send(400, 'Bad request');
  console.error(err);
  send(500, 'Something went wrong. Please try again.');
};
app.use(onError);
