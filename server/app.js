import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Pool } from 'pg';
import { PharmacyRepository } from './PharmacyRepository.js';
import { PharmacyService } from './PharmacyService.js';
import { createRouter, handleError } from './routes.js';

export function createPool(options = {}) {
  return new Pool({
    host: '127.0.0.1', port: Number(process.env.POSTGRES_PORT ?? 5432),
    database: 'trvp_019', user: 'postgres', password: process.env.POSTGRES_PASSWORD,
    ...options
  });
}

export async function createApp(pool) {
  const service = new PharmacyService(new PharmacyRepository(pool));
  await service.initialize();
  const app = express();
  // Date.toJSON() возвращает время в UTC. В API нужен только календарный день.
  app.set('json replacer', (key, value) => key === 'date' ? value.slice(0, 10) : value);
  app.use('/api', express.json(), createRouter(service));
  app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));
  app.use(handleError);
  return app;
}

async function start() {
  const pool = createPool();
  pool.on('error', error => console.error('PostgreSQL', error.message));
  try {
    const app = await createApp(pool);
    const server = app.listen(Number(process.env.PORT ?? 3019), '127.0.0.1');
    await once(server, 'listening');
    console.log(`Аптека РК6 · http://127.0.0.1:${server.address().port}/`);
    const stop = () => server.close(() => pool.end());
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch (error) {
    await pool.end();
    console.error('Ошибка запуска', error.message);
    process.exitCode = 1;
  }
}

if (import.meta.main) await start();
