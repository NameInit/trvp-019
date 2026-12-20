BEGIN;

-- Условные данные для демонстрации работы аптеки.
INSERT INTO provider (country, city)
SELECT 'Россия', city
FROM (VALUES ('Москва'), ('Санкт-Петербург'), ('Казань')) AS cities(city)
WHERE NOT EXISTS (
    SELECT 1 FROM provider p WHERE p.country = 'Россия' AND p.city = cities.city
);

WITH catalog (id, name, type, rx, city, quantity) AS (
    VALUES
        ('med-1',  'Ибупрофен',    'Таблетки',       false, 'Москва',          24),
        ('med-2',  'Витамин С',    'Капсулы',        false, 'Казань',          16),
        ('med-3',  'Амоксициллин', 'Капсулы',        true,  'Санкт-Петербург',  8),
        ('med-4',  'Аквамарин',    'Спрей для носа', false, 'Москва',          12),
        ('med-5',  'Парацетамол',  'Таблетки',       false, 'Казань',          30),
        ('med-6',  'Эвкалипт',     'Настойка',       false, 'Санкт-Петербург', 14),
        ('med-7',  'Азитромицин',  'Капсулы',        true,  'Москва',          10),
        ('med-8',  'Магний',       'Таблетки',       false, 'Казань',          18),
        ('med-9',  'Метформин',    'Таблетки',       true,  'Санкт-Петербург',  9),
        ('med-10', 'Пантенол',     'Крем',           false, 'Москва',          11),
        ('med-11', 'Лозартан',     'Таблетки',       true,  'Казань',          15),
        ('med-12', 'Витамин D',    'Капли',          false, 'Санкт-Петербург', 21)
), added AS (
    INSERT INTO medicine (id, name, type, requires_prescription, provider_id)
    SELECT id, name, type, rx,
           (SELECT min(p.id) FROM provider p WHERE p.country = 'Россия' AND p.city = c.city)
    FROM catalog c
    ON CONFLICT (id) DO NOTHING
    RETURNING id
)
-- При повторном запуске остатки существующих препаратов сохраняются.
INSERT INTO storage (medicine_id, quantity)
SELECT id, quantity FROM catalog JOIN added USING (id);

COMMIT;
