export class PharmacyError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function requireText(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new PharmacyError('INVALID_INPUT', `Заполните поле «${field}».`);
  }
  return value.trim();
}

export function validateDate(value) {
  const date = new Date(typeof value === 'string' ? value : NaN);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PharmacyError('INVALID_INPUT', 'Укажите существующую дату в формате ГГГГ-ММ-ДД.');
  }
  return date;
}

export function validateOrder({ customer, date, prescription = null }, today) {
  const orderDate = validateDate(date);
  if (orderDate < new Date(today)) throw new PharmacyError('INVALID_INPUT', 'Дата заказа не может быть в прошлом.');
  return {
    customer: requireText(customer, 'ФИО заказчика'), date: orderDate,
    prescription: prescription === null ? null : requireText(prescription, 'Рецепт')
  };
}

export function validateItem({ medicineId, quantity }) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new PharmacyError('INVALID_INPUT', 'Количество должно быть целым числом от 1.');
  }
  return { medicineId: requireText(medicineId, 'Препарат'), quantity };
}

export function checkPrescription(medicine, order) {
  if (medicine.rx && medicine.id !== order.prescription) {
    throw new PharmacyError('PRESCRIPTION_REQUIRED', `Для препарата «${medicine.name}» нужен рецепт.`);
  }
}

/** Положительная разница возвращает упаковки на склад, отрицательная резервирует их. */
export function stockDelta(before, after) {
  const changes = new Map();
  if (before) changes.set(before.medicineId, before.quantity);
  if (after) changes.set(after.medicineId, (changes.get(after.medicineId) ?? 0) - after.quantity);
  return changes;
}
