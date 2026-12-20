import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createApp, createPool } from '../server/app.js';
import { validateOrder } from '../server/rules.js';

async function startApi(t) {
  const schema = 'test_' + randomBytes(12).toString('hex');
  const pool = createPool({ options: '-c search_path=' + schema });
  let server, created = false;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise(resolve => server.close(resolve));
      if (created) await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await pool.end();
    }
  });
  assert.equal((await pool.query('SHOW search_path')).rows[0].search_path, schema);
  await pool.query(`CREATE SCHEMA ${schema}`);
  created = true;
  for (const file of ['schema.sql', 'seed.sql']) {
    await pool.query(await readFile(new URL('../database/' + file, import.meta.url), 'utf8'));
  }
  await pool.query("INSERT INTO order_list (customer_name, order_date) VALUES ('Тест', '2000-01-01')");
  const app = await createApp(pool);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return client(`http://127.0.0.1:${server.address().port}/api`);
}

function client(base) {
  const send = (method, path, data) => fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });
  async function request(method, path, data, status = 200) {
    const response = await send(method, path, data);
    const text = await response.text();
    assert.equal(response.status, status, `${method} ${path} — ${text}`);
    return text && JSON.parse(text);
  }
  const stock = async id => (await request('GET', '/medicines')).find(m => m.id === id).stock;
  return { send, request, stock };
}

test('Дата заказа в JavaScript — Date, в JSON — календарный день', async t => {
  const { request } = await startApi(t);
  const { today } = await request('GET', '/day');
  const data = { customer: 'Анна', date: today };
  assert.deepEqual(validateOrder(data, today).date, new Date(today));
  const order = await request('POST', '/orders', data, 201);
  assert.equal(order.date, today);
  assert.equal((await request('GET', '/orders/' + order.id)).date, today);
});

test('Остатки при создании, изменении и удалении позиции', async t => {
  const { request, stock } = await startApi(t);
  assert.deepEqual(await request('GET', '/orders'), []);
  const { today } = await request('GET', '/day');
  const data = { customer: 'Иванов Иван', date: today, prescription: null };
  await request('POST', '/orders', { ...data, date: '2000-01-01' }, 400);
  const order = await request('POST', '/orders', data, 201);
  const path = '/orders/' + order.id;
  const item = { medicineId: 'med-1', quantity: 2 };
  const line = await request('POST', path + '/items', item, 201);
  assert.equal(await stock('med-1'), 22);
  const url = '/items/' + line.id;
  await request('PUT', url, { medicineId: 'med-2', quantity: 17 }, 409);
  assert.equal(await stock('med-1'), 22);
  assert.equal(await stock('med-2'), 16);
  await request('PUT', url, { ...item, quantity: 24 });
  assert.equal(await stock('med-1'), 0);
  await request('DELETE', url, undefined, 204);
  assert.equal(await stock('med-1'), 24);
  assert.deepEqual((await request('GET', path)).items, []);
});

test('Перенос сохраняет ID и резерв, проверяет рецепт получателя', async t => {
  const { request, stock } = await startApi(t);
  const { today } = await request('GET', '/day');
  const data = { customer: 'Петров Пётр', date: today, prescription: null };
  const rx = { ...data, prescription: 'med-3' };
  const source = await request('POST', '/orders', rx, 201);
  const target = await request('POST', '/orders', data, 201);
  const item = await request('POST', `/orders/${source.id}/items`, { medicineId: 'med-3', quantity: 2 }, 201);
  const move = status => request('PATCH', '/items/' + item.id, { targetOrderId: target.id }, status);
  await move(409);
  await request('PUT', '/orders/' + source.id, data, 409);
  await request('PUT', '/orders/' + target.id, rx);
  assert.equal((await move(200)).id, item.id);
  assert.deepEqual((await request('GET', '/orders/' + source.id)).items, []);
  assert.equal((await request('GET', '/orders/' + target.id)).items[0].id, item.id);
  assert.equal(await stock('med-3'), 6);
  await request('DELETE', '/orders/' + target.id, undefined, 204);
  assert.equal(await stock('med-3'), 8);
});

test('Проверки полей и одновременное резервирование последних упаковок', async t => {
  const { request, send, stock } = await startApi(t);
  const { today } = await request('GET', '/day');
  const data = { customer: 'Анна', date: today };
  await request('POST', '/orders', { ...data, date: '2099-02-29' }, 400);
  const order = await request('POST', '/orders', data, 201);
  const path = '/orders/' + order.id;
  await request('PUT', path, { ...data, id: '123' }, 400);
  const item = { medicineId: 'med-1', quantity: 24 };
  const add = body => send('POST', path + '/items', body);
  assert.equal((await add({ ...item, quantity: 1.5 })).status, 400);
  const rx = await add({ medicineId: 'med-3', quantity: 1 });
  assert.equal(rx.status, 409);
  assert.equal((await rx.json()).code, 'PRESCRIPTION_REQUIRED');
  const results = await Promise.all([add(item), add(item)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  assert.equal(await stock('med-1'), 0);
  const { items } = await request('GET', path);
  assert.equal(items.length, 1);
  await request('PUT', '/items/' + items[0].id, { ...item, id: '123' }, 400);
});

test('Два запроса на смену одного дня закрывают его один раз', async t => {
  const { request, send, stock } = await startApi(t);
  const { today } = await request('GET', '/day');
  const next = new Date(today);
  next.setUTCDate(next.getUTCDate() + 1);
  const tomorrow = next.toISOString().slice(0, 10);
  const data = { customer: 'Тест', date: today, prescription: null };
  const order = await request('POST', '/orders', data, 201);
  const future = await request('POST', '/orders', { ...data, date: tomorrow }, 201);
  await request('POST', `/orders/${order.id}/items`, { medicineId: 'med-1', quantity: 24 }, 201);
  const advance = () => send('POST', '/day/advance', { expectedDate: today });
  const responses = await Promise.all([advance(), advance()]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  assert.equal((await responses.find(r => r.ok).json()).dispatched, 1);
  assert.equal((await request('GET', '/day')).today, tomorrow);
  assert.deepEqual((await request('GET', '/orders')).map(o => o.id), [future.id]);
  await request('GET', '/orders/' + order.id, undefined, 404);
  const remaining = await stock('med-1');
  assert.ok(remaining >= 1 && remaining <= 8);
});
