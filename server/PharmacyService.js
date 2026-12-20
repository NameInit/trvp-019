import {
  PharmacyError, checkPrescription, requireText, stockDelta, validateDate, validateItem, validateOrder
} from './rules.js';

const MAX_DELIVERY = 8;

function required(record, name) {
  if (!record) throw new PharmacyError('NOT_FOUND', `Нет записи «${name}».`);
  return record;
}

function nextDay(today) {
  const date = new Date(today);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export class PharmacyService {
  #repository;
  #today;
  #pending = Promise.resolve();

  constructor(repository) {
    this.#repository = repository;
  }

  async initialize() {
    const now = new Date();
    const localDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    this.#today = new Date(localDay).toISOString().slice(0, 10);
    await this.#repository.deleteBefore(this.#today);
  }

  /** В одном процессе запись и смена дня выполняются последовательно, в том числе при ошибках. */
  async #enqueueWrite(work, afterCommit) {
    const previous = this.#pending;
    const { promise, resolve } = Promise.withResolvers();
    this.#pending = promise;
    await previous;
    try {
      const result = await this.#repository.transaction(work);
      afterCommit?.(result);
      return result;
    } finally {
      resolve();
    }
  }

  getDay() { return this.#today; }
  listOrders() { return this.#repository.listOrders(); }

  listMedicines(q = '') {
    if (typeof q !== 'string') throw new PharmacyError('INVALID_INPUT', 'Введите строку поиска.');
    return this.#repository.listMedicines(q.trim());
  }

  async getOrder(id, tx = this.#repository) {
    return required(await tx.findOrder(id), 'Заказ');
  }

  saveOrder(id, data) {
    return this.#enqueueWrite(async tx => {
      const order = validateOrder(data, this.#today);
      if (order.prescription) required(await tx.findMedicine(order.prescription), 'Препарат');
      if (id) {
        for (const medicine of await tx.listOrderMedicines(id)) checkPrescription(medicine, order);
      }
      return required(await tx.saveOrder(id, order), 'Заказ');
    });
  }

  deleteOrder(id) {
    return this.#enqueueWrite(async tx => {
      const order = await this.getOrder(id, tx);
      for (const item of order.items) await this.#applyStock(tx, item, null);
      await tx.deleteOrder(id);
    });
  }

  async #applyStock(tx, before, after) {
    for (const [id, delta] of stockDelta(before, after)) {
      if (delta && !await tx.changeStock(id, delta)) {
        throw new PharmacyError('OUT_OF_STOCK', 'Недостаточно упаковок препарата на складе.');
      }
    }
  }

  async #saveItem(tx, orderId, previous, data) {
    const item = validateItem(data);
    const order = await this.getOrder(orderId, tx);
    const medicine = required(await tx.findMedicine(item.medicineId), 'Препарат');
    checkPrescription(medicine, order);
    await this.#applyStock(tx, previous, item);
    return tx.saveItem(previous?.id, { orderId, ...item });
  }

  addItem(orderId, data) {
    return this.#enqueueWrite(tx => this.#saveItem(tx, orderId, null, data));
  }

  updateItem(id, data) {
    return this.#enqueueWrite(async tx => {
      const item = required(await tx.findItem(id), 'Позиция');
      return this.#saveItem(tx, item.orderId, item, data);
    });
  }

  moveItem(id, targetOrderId) {
    return this.#enqueueWrite(async tx => {
      const item = required(await tx.findItem(id), 'Позиция');
      const target = await this.getOrder(requireText(targetOrderId, 'Заказ'), tx);
      if (target.id === item.orderId) throw new PharmacyError('INVALID_INPUT', 'Выберите другой заказ.');
      checkPrescription(await tx.findMedicine(item.medicineId), target);
      return tx.moveItem(id, target.id);
    });
  }

  removeItem(id) {
    return this.#enqueueWrite(async tx => {
      const item = required(await tx.findItem(id), 'Позиция');
      await this.#applyStock(tx, item, null);
      await tx.deleteItem(id);
    });
  }

  advanceDay(expectedDate) {
    return this.#enqueueWrite(async tx => {
      validateDate(expectedDate);
      if (expectedDate !== this.#today) throw new PharmacyError('DAY_CHANGED', 'Рабочий день уже изменился.');
      const dispatched = await tx.dispatchDay(this.#today);
      const received = await tx.restock(MAX_DELIVERY);
      return { today: nextDay(this.#today), dispatched, received };
    }, result => { this.#today = result.today; });
  }
}
