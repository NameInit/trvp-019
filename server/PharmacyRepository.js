const ORDER = `id, customer_name AS customer, order_date::timestamp AT TIME ZONE 'UTC' AS date,
               prescription_medicine_id AS prescription`;
const ITEM = 'id, order_id AS "orderId", medicine_id AS "medicineId", quantity';
const MEDICINES = `SELECT m.id, m.name, m.type, m.requires_prescription AS rx, s.quantity AS stock
                   FROM medicine m JOIN storage s ON s.medicine_id = m.id`;

export class PharmacyRepository {
  #db;

  constructor(db) {
    this.#db = db;
  }

  /** @param {(tx: PharmacyRepository) => Promise<unknown>} work Все запросы используют один клиент. */
  async transaction(work) {
    const client = await this.#db.connect();
    try {
      await client.query('BEGIN');
      const result = await work(new PharmacyRepository(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async #rows(sql, params = []) {
    return (await this.#db.query(sql, params)).rows;
  }

  async #one(sql, params) {
    return (await this.#rows(sql, params))[0];
  }

  listMedicines(q) {
    return this.#rows(`${MEDICINES}
      WHERE strpos(lower(m.name || ' ' || m.type), lower($1)) > 0 ORDER BY s.id`, [q]);
  }

  findMedicine(id) {
    return this.#one(`${MEDICINES} WHERE m.id = $1`, [id]);
  }

  listOrderMedicines(orderId) {
    return this.#rows(`${MEDICINES}
      WHERE m.id IN (SELECT medicine_id FROM order_line WHERE order_id = $1)`, [orderId]);
  }

  listOrders() {
    return this.#rows(`SELECT ${ORDER},
      COALESCE((SELECT sum(quantity) FROM order_line WHERE order_id = o.id), 0)::float8 AS total
      FROM order_list o ORDER BY order_date, customer_name, id`);
  }

  findOrder(id) {
    return this.#one(`SELECT ${ORDER},
      (SELECT COALESCE(json_agg(line ORDER BY line.id), '[]')
       FROM (SELECT ${ITEM} FROM order_line WHERE order_id = $1) line) AS items
      FROM order_list WHERE id = $1`, [id]);
  }

  saveOrder(id, { customer, date, prescription }) {
    const values = [customer, date.toISOString().slice(0, 10), prescription];
    if (!id) return this.#one(`INSERT INTO order_list (customer_name, order_date, prescription_medicine_id)
      VALUES ($1, $2, $3) RETURNING ${ORDER}`, values);
    return this.#one(`UPDATE order_list SET customer_name = $1, order_date = $2,
      prescription_medicine_id = $3 WHERE id = $4 RETURNING ${ORDER}`, [...values, id]);
  }

  deleteOrder(id) {
    return this.#db.query('DELETE FROM order_list WHERE id = $1', [id]);
  }

  findItem(id) {
    return this.#one(`SELECT ${ITEM} FROM order_line WHERE id = $1`, [id]);
  }

  saveItem(id, { orderId, medicineId, quantity }) {
    if (!id) return this.#one(`INSERT INTO order_line (order_id, medicine_id, quantity)
      VALUES ($1, $2, $3) RETURNING ${ITEM}`, [orderId, medicineId, quantity]);
    return this.#one(`UPDATE order_line SET medicine_id = $1, quantity = $2
      WHERE id = $3 RETURNING ${ITEM}`, [medicineId, quantity, id]);
  }

  moveItem(id, targetOrderId) {
    return this.#one(`UPDATE order_line SET order_id = $2 WHERE id = $1 RETURNING ${ITEM}`, [id, targetOrderId]);
  }

  deleteItem(id) {
    return this.#db.query('DELETE FROM order_line WHERE id = $1', [id]);
  }

  async changeStock(id, delta) {
    const result = await this.#db.query(`UPDATE storage SET quantity = quantity + $2::bigint
      WHERE medicine_id = $1 AND quantity + $2::bigint >= 0`, [id, delta]);
    return result.rowCount === 1;
  }

  deleteBefore(date) {
    return this.#db.query('DELETE FROM order_list WHERE order_date < $1', [date]);
  }

  async dispatchDay(date) {
    return (await this.#db.query('DELETE FROM order_list WHERE order_date = $1', [date])).rowCount;
  }

  async restock(max) {
    const deliveries = await this.#rows(`WITH batch AS (
      SELECT id, 1 + floor(random() * $1)::int AS amount FROM storage
    ) UPDATE storage s SET quantity = s.quantity + b.amount
      FROM batch b WHERE s.id = b.id RETURNING b.amount`, [max]);
    return deliveries.reduce((sum, row) => sum + row.amount, 0);
  }
}
