/** JSON-запрос к серверу. Для ответа 204 результат не нужен. */
export async function request(path, { method = 'GET', body } = {}) {
  let response, data;
  try {
    response = await fetch('/api' + path, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (response.status === 204) return;
    data = JSON.parse(await response.text(), (key, value) => key === 'date' ? new Date(value) : value);
  } catch {
    throw new Error('Не удалось получить ответ сервера. Проверьте подключение и обновите страницу.');
  }

  if (!response.ok) {
    throw Object.assign(new Error(data.message), { code: data.code, status: response.status });
  }
  return data;
}
