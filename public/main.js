import { request } from './api.js';
import { mountHeader, page, render, shortId, showError } from './view.js';
import { confirmAction, editItem, editOrder, moveItem } from './dialogs.js';

const SELECTED_ORDER = 'rk6.orderId';
const params = new URLSearchParams(location.search);
const main = document.querySelector('main');
let data;

async function refresh(requestedId) {
  main.inert = true;
  try {
    const [{ today }, medicines, orders] = await Promise.all([
      request('/day'), request('/medicines'), request('/orders')
    ]);
    const id = requestedId ?? sessionStorage.getItem(SELECTED_ORDER);
    let active = id ? orders.find(order => order.id === id) : orders[0];
    if (active && page !== 'orders') active = await request('/orders/' + encodeURIComponent(active.id));
    if (active) sessionStorage.setItem(SELECTED_ORDER, active.id);
    else sessionStorage.removeItem(SELECTED_ORDER);
    data = { today, medicines, orders, active };
    render(data);
    if (id && !active && page !== 'orders') showError('Заказ больше недоступен. Выберите другой или создайте новый.');
    if (page === 'cart' && active && location.search) history.replaceState(null, '', 'cart.html');
  } catch (error) {
    if (data) render(data);
    showError(error.message);
  } finally {
    main.inert = false;
  }
}

async function change(method, path, body, destination) {
  main.inert = true;
  try {
    await request(path, { method, body });
    if (destination) location.assign(destination);
    else await refresh();
  } catch (error) {
    if (error.code !== 'DAY_CHANGED' && error.status !== 404) throw error;
    await refresh();
    showError(error.message);
  } finally {
    main.inert = false;
  }
}

function addItem(orderId, medicineId) {
  return change('POST', `/orders/${encodeURIComponent(orderId)}/items`, { medicineId, quantity: 1 });
}

function orderForm(order, firstMedicine) {
  editOrder(order, data, async values => {
    const body = { ...values, prescription: values.prescription || null };
    if (order) return change('PUT', '/orders/' + encodeURIComponent(order.id), body);

    const { id } = await request('/orders', { method: 'POST', body });
    sessionStorage.setItem(SELECTED_ORDER, id);
    if (!firstMedicine) return location.assign('index.html');
    try {
      await addItem(id, firstMedicine.id);
    } catch (error) {
      // Заказ уже создан. Повторять нужно только добавление позиции.
      await refresh();
      showError('Заказ создан. ' + error.message);
    }
  }, firstMedicine);
}

function confirmDay() {
  const expectedDate = data.today;
  const today = Date.parse(expectedDate);
  const count = data.orders.filter(order => order.date.getTime() === today).length;
  confirmAction('Перейти на следующий день?',
    `Заказов к передаче курьерам — ${count}. Они исчезнут из списка, а запасы пополнятся.`,
    'Следующий день', () => change('POST', '/day/advance', { expectedDate }, 'orders.html'));
}

function handleItem(action, item) {
  const path = '/items/' + encodeURIComponent(item.id);
  const { medicineId, quantity } = item;
  const medicine = data.medicines.find(m => m.id === medicineId);
  if (action === 'change') {
    return editItem(item, data.medicines, values =>
      change('PUT', path, { medicineId: values.medicineId, quantity: Number(values.quantity) }));
  }
  if (action === 'move') {
    const targets = data.orders.filter(order => order.id !== data.active.id);
    return moveItem(item, medicine, targets, ({ target }) => change('PATCH', path, { targetOrderId: target }));
  }
  if (action === 'remove' || (action === 'less' && quantity === 1)) {
    return confirmAction('Удалить позицию?', `${medicine.name} · ${quantity} шт.`,
      'Удалить', () => change('DELETE', path));
  }
  return change('PUT', path, { medicineId, quantity: quantity + (action === 'more' ? 1 : -1) });
}

function handleButton(button) {
  const { action } = button.dataset;
  const id = button.closest('article')?.dataset.id;
  const order = button.closest('.entry') ? data.orders.find(entry => entry.id === id) : data.active;
  switch (action) {
    case 'day': return confirmDay();
    case 'new': return orderForm();
    case 'edit': return orderForm(order);
    case 'delete':
      return confirmAction(`Удалить заказ №${shortId(id)}?`, order.customer + '. Препараты вернутся на склад.',
        'Удалить', () => change('DELETE', '/orders/' + encodeURIComponent(id)));
    case 'add':
      if (order) return addItem(order.id, id);
      if (data.orders.length) return showError('Сначала выберите заказ.');
      return orderForm(null, data.medicines.find(m => m.id === id));
    case 'less': case 'more': case 'change': case 'remove': case 'move': {
      const lineId = button.closest('[data-line]')?.dataset.line ?? id;
      return handleItem(action, order.items.find(item => item.id === lineId));
    }
  }
}

mountHeader();
if (page === 'catalog') {
  const search = document.querySelector('[name=q]');
  search.value = params.get('q') ?? '';
  search.oninput = () => { if (data) render(data); };
}
await refresh(page === 'cart' ? params.get('order') : null);

document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button || !data || main.inert) return;
  try {
    await handleButton(button);
  } catch (error) {
    showError(error.message);
  }
});
document.addEventListener('change', event => {
  if (event.target.id === 'current') refresh(event.target.value);
});
window.addEventListener('pageshow', event => {
  if (event.persisted) refresh();
});
