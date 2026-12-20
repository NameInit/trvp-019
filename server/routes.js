import { Router } from 'express';
import { PharmacyError } from './rules.js';

const ORDER_FIELDS = ['customer', 'date', 'prescription'];
const ITEM_FIELDS = ['medicineId', 'quantity'];

function fields({ body }, allowed) {
  if (!body || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key))) {
    throw new PharmacyError('INVALID_INPUT', 'Проверьте поля запроса. ID записи менять нельзя.');
  }
  return body;
}

export function createRouter(service) {
  const router = Router();
  router.get('/medicines', async (req, res) => res.json(await service.listMedicines(req.query.q)));
  router.get('/orders', async (req, res) => res.json(await service.listOrders()));
  router.get('/orders/:id', async (req, res) => res.json(await service.getOrder(req.params.id)));
  router.post('/orders', async (req, res) =>
    res.status(201).json(await service.saveOrder(null, fields(req, ORDER_FIELDS))));
  router.put('/orders/:id', async (req, res) =>
    res.json(await service.saveOrder(req.params.id, fields(req, ORDER_FIELDS))));
  router.delete('/orders/:id', async (req, res) => {
    await service.deleteOrder(req.params.id);
    res.sendStatus(204);
  });

  router.post('/orders/:id/items', async (req, res) =>
    res.status(201).json(await service.addItem(req.params.id, fields(req, ITEM_FIELDS))));
  router.put('/items/:id', async (req, res) =>
    res.json(await service.updateItem(req.params.id, fields(req, ITEM_FIELDS))));
  router.patch('/items/:id', async (req, res) =>
    res.json(await service.moveItem(req.params.id, fields(req, ['targetOrderId']).targetOrderId)));
  router.delete('/items/:id', async (req, res) => {
    await service.removeItem(req.params.id);
    res.sendStatus(204);
  });

  router.get('/day', (req, res) => res.json({ today: service.getDay() }));
  router.post('/day/advance', async (req, res) =>
    res.json(await service.advanceDay(fields(req, ['expectedDate']).expectedDate)));
  router.use(() => { throw new PharmacyError('NOT_FOUND', 'Маршрут не найден.'); });
  return router;
}

export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof PharmacyError) {
    const status = { INVALID_INPUT: 400, NOT_FOUND: 404 }[error.code] ?? 409;
    return res.status(status).json({ code: error.code, message: error.message });
  }
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ code: 'INVALID_INPUT', message: 'Некорректный запрос.' });
  }
  console.error(error);
  res.status(500).json({ code: 'SERVER_ERROR', message: 'Внутренняя ошибка сервера.' });
}
