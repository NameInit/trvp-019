export const page = document.body.dataset.page;
const total = order => order?.total ?? order?.items?.reduce((sum, line) => sum + line.quantity, 0) ?? 0;
export const shortId = id => id.slice(0, 8);
const dateText = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC' }).format;
const orderLabel = order => `№${shortId(order.id)} · ${order.customer}`;

export function fillOrders(select, orders, withDate = false) {
  for (const order of orders) {
    const label = orderLabel(order) + (withDate ? ' · ' + dateText(order.date) : '');
    const option = new Option(label, order.id);
    option.title = order.id;
    select.add(option);
  }
}

export function showError(text) {
  const message = document.querySelector('main [role=alert]');
  message.textContent = text;
  message.scrollIntoView({ block: 'nearest' });
}

export function mountHeader() {
  document.querySelector('header').innerHTML = `
    <div class="top">
      <div class="wrap">
        <span class="role"><svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>Кабинет провизора</span>
        <time></time><button data-action="day">Следующий день →</button>
      </div>
    </div>
    <nav class="wrap">
      <a href="index.html" class="brand" aria-label="Аптека РК6"><svg viewBox="0 0 24 24"><path d="M3 12h18M12 3v18"/></svg><span>Аптека</span> РК6</a>
      <a href="index.html" class="primary catalog"><svg viewBox="0 0 24 24"><path d="M3 5h18M3 12h18M3 19h18"/></svg>Каталог</a>
      <form action="index.html" role="search">
        <input type="search" name="q" aria-label="Найти препарат" placeholder="Найти препарат">
        <span class="hint" aria-hidden="true">Искать <span>ибупрофен, витамин С, капсулы…</span></span>
        <button aria-label="Искать"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="8"/><path d="m16 16 6 6"/></svg></button>
      </form>
      <a href="orders.html" class="tab orders"><svg viewBox="0 0 24 24"><rect x="8" y="2" width="8" height="4" rx="2"/><path d="M8 4H6q-2 0-2 2v14q0 2 2 2h12q2 0 2-2V6q0-2-2-2h-2m-8 7h.1m3.4 0h4.5m-8 5h.1m3.4 0h4.5"/></svg>Заказы</a>
      <a href="cart.html" class="tab cart"><svg viewBox="0 0 24 24"><path d="M1 3h3l3 12h12l3-9H5"/><circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/></svg>Корзина<span id="badge"></span></a>
    </nav>`;
  document.querySelector(`nav .${page}`).setAttribute('aria-current', 'page');
}

function rowFor(id) {
  const row = document.querySelector('#row').content.firstElementChild.cloneNode(true);
  row.dataset.id = id;
  return row;
}

function showMedicine(row, medicine) {
  const pack = /^med-([1-9]|1[0-2])$/.exec(medicine.id);
  row.querySelector('use').setAttribute('href', `medicine.svg#rxpack-${pack ? pack[1] - 1 : 'fallback'}`);
  row.querySelector('h2').textContent = medicine.name;
}

function showQuantity(row, item, name) {
  const buy = row.querySelector('.buy');
  buy.dataset.line = item.id;
  buy.innerHTML = `<button data-action="less">−</button><span></span><button data-action="more">+</button>`;
  buy.querySelector('span').textContent = `${item.quantity} шт.`;
  buy.firstElementChild.setAttribute('aria-label', 'Уменьшить количество · ' + name);
  buy.lastElementChild.setAttribute('aria-label', 'Увеличить количество · ' + name);
}

function product(medicine, order) {
  const row = rowFor(medicine.id);
  const lines = order?.items.filter(item => item.medicineId === medicine.id) ?? [];
  showMedicine(row, medicine);
  row.querySelector('.type').textContent = medicine.type;
  row.querySelector('.stock').textContent = `В наличии ${medicine.stock} шт.`;
  row.querySelector('.rx').hidden = !medicine.rx;
  if (lines.length === 1) {
    showQuantity(row, lines[0], medicine.name);
  } else if (lines.length > 1) {
    row.querySelector('.buy').innerHTML = '<a class="outline" href="cart.html">В корзине →</a>';
  }
  return row;
}

function cartLine(item, medicines) {
  const row = rowFor(item.id);
  const medicine = medicines.find(m => m.id === item.medicineId);
  showMedicine(row, medicine);
  showQuantity(row, item, medicine.name);
  const details = row.querySelector('.details');
  details.textContent = `Позиция №${shortId(item.id)} · Остаток ${medicine.stock} шт.`;
  details.title = item.id;
  return row;
}

function prescription(order, medicines) {
  const medicine = medicines.find(m => m.id === order.prescription);
  return medicine ? 'Рецепт — ' + medicine.name : 'Без рецепта';
}

function orderRow(order, data) {
  const row = rowFor(order.id);
  row.classList.toggle('selected', order.id === data.active?.id);
  row.querySelector('.number').textContent = '№' + shortId(order.id);
  row.querySelector('.number').title = order.id;
  row.querySelector('h2').textContent = order.customer;
  row.querySelector('.details').textContent = `${dateText(order.date)} · Упаковок — ${total(order)}`;
  row.querySelector('.prescription').textContent = prescription(order, data.medicines);
  row.querySelector('a').href = 'cart.html?order=' + encodeURIComponent(order.id);
  return row;
}

function orderBar({ orders, active: order, medicines }) {
  const bar = document.querySelector('.order-bar');
  if (!orders.length) {
    bar.textContent = 'Сначала создайте заказ.';
    if (page === 'cart') bar.insertAdjacentHTML('beforeend', '<button data-action="new">+ Новый заказ</button>');
    return;
  }
  bar.innerHTML = '<label>Заказ <select id="current"></select></label>';
  const select = bar.querySelector('select');
  fillOrders(select, orders);
  if (!order) {
    const prompt = new Option('Выберите заказ', '', true, true);
    prompt.disabled = true;
    select.add(prompt, 0);
    return;
  }
  bar.insertAdjacentHTML('beforeend', '<time></time><span></span><button data-action="edit">Изменить</button>');
  select.value = order.id;
  select.title = order.id;
  bar.querySelector('time').textContent = dateText(order.date);
  bar.querySelector('span').textContent = prescription(order, medicines);
}

export function render(data) {
  const order = data.active;
  document.querySelector('main [role=alert]').textContent = '';
  document.querySelector('.top time').textContent = dateText(new Date(data.today));
  document.querySelector('#badge').textContent = total(order) || '';
  if (page !== 'orders') orderBar(data);

  let rows;
  if (page === 'orders') {
    rows = data.orders.map(entry => orderRow(entry, data));
  } else if (page === 'cart') {
    const number = document.querySelector('#order-number');
    document.querySelector('.heading a').hidden = !order;
    number.textContent = order ? ' заказа №' + shortId(order.id) : '';
    number.title = order?.id ?? '';
    document.querySelector('#total').textContent = total(order);
    rows = order?.items.map(item => cartLine(item, data.medicines)) ?? [];
  } else {
    const query = document.querySelector('[name=q]').value.toLowerCase().trim();
    rows = data.medicines.filter(m => (m.name + ' ' + m.type).toLowerCase().includes(query))
      .map(m => product(m, order));
  }
  document.querySelector('#items').replaceChildren(...rows);
  document.querySelector('#empty').hidden = rows.length > 0;
}
