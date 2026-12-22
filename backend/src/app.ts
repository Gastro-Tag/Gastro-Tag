import 'express-async-errors';
import express from 'express';
import helmet  from 'helmet';
import cors    from 'cors';
import { z }   from 'zod';

import router         from './routes';
import { errorHandler } from './middlewares/errorHandler';
import { accessLog }    from './middlewares/accessLog';
import { logger }       from './utils/logger';
import { prisma }       from './prisma/client';

// Mensagens padrão do zod em português (as dos schemas continuam valendo quando definidas).
z.config(z.locales.ptBR());

// Limite do corpo JSON. Nenhuma rota precisa de mais; acima disso a resposta é 413.
export const JSON_BODY_LIMIT = '100kb';

const app = express();

// Quantos proxies confiáveis existem à frente da API. Sem isso, o limite de
// tentativas vê todos os aparelhos como um só; valor maior permite forjar o IP.
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error('TRUST_PROXY_HOPS deve ser um número inteiro maior ou igual a 0.');
}
app.set('trust proxy', trustProxyHops);

// ── Security & parsing ────────────────────────────────────
// ── Logging ───────────────────────────────────────────────
// Antes do parser: JSON inválido e corpo grande demais também aparecem no log.
if (process.env.NODE_ENV !== 'test') app.use(accessLog);

app.use(helmet());
app.use(cors({
  origin:      process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  credentials: true,
}));
app.use(express.json({ limit: JSON_BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: JSON_BODY_LIMIT }));

// ── Health check ──────────────────────────────────────────
// Confere o banco; sem detalhes do erro na resposta. /health: healthcheck do Docker (rede interna).
// /api/health: o mesmo, alcançável pelo site, para um monitor externo avisar quando o sistema cair.
app.get(['/health', '/api/health'], async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', db: 'ok' });
  } catch (error) {
    logger.error('Health check: banco indisponível', { message: (error as Error).message });
    res.status(503).json({ status: 'error', db: 'error' });
  }
});

// ── API routes ────────────────────────────────────────────
app.use('/api', router);

// ── 404 ───────────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ success: false, error: { message: 'Rota não encontrada.', code: 'NOT_FOUND' } }));

// ── Error handler (must be last) ─────────────────────────
app.use(errorHandler);

export default app;
