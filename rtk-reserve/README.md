# Резерв материалов для монтажных заявок (Hack iN Home 2026, РТК ИТ)

Веб-прототип для диспетчера: загружает JSON с заявками и остатками, резервирует
материалы по приоритету, показывает дефициты, отменяет резерв и перераспределяет
освободившееся, выгружает результат в JSON.

## Запуск

Нужен Python 3.10+.

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt
python backend/run.py
```

Откройте http://127.0.0.1:8000. Интернет после установки зависимостей не нужен.

Тесты: `cd backend && python -m unittest discover -s tests -v`

## Открытый сценарий проверки

1. Загрузить `data/demo.json`.
2. R101, R103, R104 — «зарезервирована», R102 — «ожидает»: не хватает 2 CORD и 2 ONT.
   Свободно: CORD 2, ONT 2, ADAPTER 1.
3. Скачать результат — совпадает с `data/expected/expected_before_cancel.json`.
4. Отменить R101: R103 и R104 сохраняют резерв, R102 получает резерв.
5. Скачать результат — совпадает с `data/expected/expected_after_cancel_R101.json`.
   Свободно: 1 ONT, CORD и ADAPTER — 0.

## Правила расчёта

- Заявки обрабатываются по приоритету (1 — раньше 2 и 3), при равенстве — по номеру заявки.
- Резерв создаётся только на всю заявку целиком.
- Если не хватает — статус `waiting`, в `shortages` коды и недостающее количество.
  Ожидающая заявка не блокирует заявки ниже по очереди.
- Отмена возвращает материалы и заново обрабатывает только ожидающие заявки;
  резервы остальных не меняются. Отменённая заявка остаётся `cancelled`.
- При ошибке импорта показывается причина, предыдущий набор сохраняется.

## API

| Метод | Путь | Что делает |
|---|---|---|
| POST | `/api/import` | Тело запроса — сам JSON-файл. 200 + состояние, либо 400 `{"error":{"code","message"}}` |
| GET | `/api/state` | Состояние: `stock`, `free_stock`, `summary`, `requests[]`. Фильтры `?status=waiting&material=CORD` |
| POST | `/api/requests/{id}/cancel` | Отмена резерва, в ответ новое состояние. 404 — нет заявки, 409 — резерва нет |
| GET | `/api/export` | Скачивание `result.json` в формате эталонов |

Пример загрузки с фронта:

```js
const res = await fetch("/api/import", { method: "POST", body: fileInput.files[0] });
const data = await res.json();
if (!res.ok) showError(data.error.message); else render(data);
```

## Структура

```
backend/   Flask-сервер, логика распределения, тесты
frontend/  статика интерфейса (index.html), раздаётся сервером на /
data/      demo.json и эталоны
```
