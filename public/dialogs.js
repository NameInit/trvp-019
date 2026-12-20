import { fillOrders, shortId } from './view.js';

const dialog = document.createElement('dialog');
dialog.setAttribute('aria-labelledby', 'title');
document.body.append(dialog);

function openForm(title, fields, action, onSave) {
  dialog.innerHTML = `
    <form>
      <div class="heading"><h2 id="title"></h2><button type="button" aria-label="Закрыть">×</button></div>
      ${fields}
      <p role="alert"></p>
      <div class="actions">
        <button type="button">Отмена</button>
        <button class="primary" type="submit"></button>
      </div>
    </form>`;
  dialog.querySelector('h2').textContent = title;
  const submit = dialog.querySelector('[type=submit]');
  submit.textContent = action;
  submit.classList.toggle('danger', action === 'Удалить');
  dialog.querySelectorAll('[type=button]').forEach(button => button.onclick = () => dialog.close());
  const form = dialog.querySelector('form');
  form.oninput = () => { form.querySelector('[role=alert]').textContent = ''; };
  form.onsubmit = event => submitForm(event, onSave);
  return form.elements;
}

async function submitForm(event, onSave) {
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    await onSave(Object.fromEntries(new FormData(form)));
    if (form.isConnected) dialog.close();
  } catch (error) {
    form.querySelector('[role=alert]').textContent = error.message;
  } finally {
    submit.disabled = false;
  }
}

export function confirmAction(title, message, action, onSave) {
  openForm(title, '<p class="message"></p>', action, onSave);
  dialog.querySelector('.message').textContent = message;
  dialog.showModal();
}

export function editOrder(order, data, onSave, firstMedicine) {
  const title = order ? 'Изменить заказ №' + shortId(order.id) : 'Новый заказ';
  const action = order ? 'Сохранить' : 'Создать заказ';
  const fields = openForm(firstMedicine ? title + ' · ' + firstMedicine.name : title, `
    <label>ФИО заказчика<input name="customer" maxlength="110" required autofocus></label>
    <label>Дата заказа<input type="date" name="date" required></label>
    <label>Рецепт на препарат<select name="prescription"><option value="">Без рецепта</option></select></label>
  `, firstMedicine ? 'Создать и добавить' : action, onSave);
  dialog.querySelector('h2').title = order?.id ?? '';
  fields.customer.value = order?.customer ?? '';
  fields.date.min = data.today;
  fields.date.valueAsDate = order?.date ?? new Date(data.today);
  const needsPrescription = firstMedicine?.rx;
  if (needsPrescription) {
    fields.prescription.required = true;
    fields.prescription.options[0].text = 'Выберите рецепт';
  }
  for (const medicine of needsPrescription ? [firstMedicine] : data.medicines.filter(m => m.rx)) {
    fields.prescription.add(new Option(medicine.name, medicine.id));
  }
  fields.prescription.value = order?.prescription ?? '';
  dialog.showModal();
}

export function editItem(item, medicines, onSave) {
  const fields = openForm('Изменить позицию №' + shortId(item.id), `
    <label>Препарат<select name="medicineId" autofocus></select></label>
    <label>Количество, шт.<input type="number" name="quantity" min="1" step="1" required></label>
  `, 'Сохранить', onSave);
  dialog.querySelector('h2').title = item.id;
  for (const medicine of medicines) {
    fields.medicineId.add(new Option(medicine.name + (medicine.rx ? ' · по рецепту' : ''), medicine.id));
  }
  fields.medicineId.value = item.medicineId;
  fields.quantity.value = item.quantity;
  dialog.showModal();
}

export function moveItem(item, medicine, orders, onSave) {
  if (!orders.length) throw new Error('Для переноса сначала создайте второй заказ.');
  const fields = openForm('Перенести позицию', `
    <p class="message"></p>
    <label>В какой заказ<select name="target" autofocus></select></label>
  `, 'Перенести', onSave);
  dialog.querySelector('.message').textContent = `${medicine.name} · ${item.quantity} шт.`;
  fillOrders(fields.target, orders, true);
  dialog.showModal();
}
