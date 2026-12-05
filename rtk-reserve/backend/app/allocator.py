"""Ядро: проверка входного файла и распределение материалов.

Правила (выведены из задания и подтверждены двумя эталонами):
  * заявки обрабатываются по (priority, номер заявки) по возрастанию;
  * резерв создаётся только на заявку целиком (частичного резерва нет);
  * заявка, которой не хватает материалов, получает статус waiting и
    словарь shortages: {код: сколько не хватает на момент её обработки};
    такая заявка НЕ блокирует следующие: заявки с меньшим приоритетом
    могут получить резерв из того, что осталось;
  * отмена резерва возвращает материалы на склад, после чего заново
    обрабатываются только ожидающие заявки; чужие резервы не трогаются.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

MAX_REQUESTS = 500
MAX_MATERIALS = 100
MAX_ITEMS_PER_REQUEST = 20
PRIORITIES = (1, 2, 3)

RESERVED = "reserved"
WAITING = "waiting"
CANCELLED = "cancelled"


class DatasetError(ValueError):
    """Входной файл не прошёл проверку. Текст — причина для диспетчера."""


class StateError(Exception):
    """Недопустимое действие над текущим набором (код + сообщение)."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


# разбор и проверка файла 

def _is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def parse_dataset(raw: bytes):
    """Байты файла -> (stock, requests). При любой проблеме DatasetError."""
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise DatasetError("Файл должен быть в кодировке UTF-8")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        raise DatasetError(
            f"Некорректный JSON: {e.msg} (строка {e.lineno}, столбец {e.colno})"
        )

    if not isinstance(data, dict):
        raise DatasetError("Корень файла должен быть объектом с полями stock и requests")
    for key in ("stock", "requests"):
        if key not in data:
            raise DatasetError(f"Нет обязательного поля «{key}»")

    # stock
    stock = data["stock"]
    if not isinstance(stock, dict):
        raise DatasetError("Поле stock должно быть объектом {код материала: количество}")
    if len(stock) > MAX_MATERIALS:
        raise DatasetError(f"Материалов в stock больше {MAX_MATERIALS}")
    for code, qty in stock.items():
        if not code.strip():
            raise DatasetError("Код материала в stock не может быть пустым")
        if not _is_int(qty):
            raise DatasetError(f"Остаток «{code}» должен быть целым числом")
        if qty < 0:
            raise DatasetError(f"Остаток «{code}» отрицательный: {qty}")

    # requests
    reqs = data["requests"]
    if not isinstance(reqs, list):
        raise DatasetError("Поле requests должно быть списком")
    if len(reqs) > MAX_REQUESTS:
        raise DatasetError(f"Заявок больше {MAX_REQUESTS}")

    seen, parsed = set(), []
    for i, r in enumerate(reqs, 1):
        where = f"Заявка №{i} в списке"
        if not isinstance(r, dict):
            raise DatasetError(f"{where}: ожидается объект")
        for key in ("id", "priority", "items"):
            if key not in r:
                raise DatasetError(f"{where}: нет поля «{key}»")
        rid = r["id"]
        if not isinstance(rid, str) or not rid.strip():
            raise DatasetError(f"{where}: id должен быть непустой строкой")
        where = f"Заявка {rid}"
        if rid in seen:
            raise DatasetError(f"{where}: id повторяется")
        seen.add(rid)
        if not _is_int(r["priority"]) or r["priority"] not in PRIORITIES:
            raise DatasetError(
                f"{where}: priority должен быть целым из {list(PRIORITIES)}"
            )
        items = r["items"]
        if not isinstance(items, dict) or not items:
            raise DatasetError(f"{where}: items должен быть непустым объектом")
        if len(items) > MAX_ITEMS_PER_REQUEST:
            raise DatasetError(f"{where}: позиций больше {MAX_ITEMS_PER_REQUEST}")
        for code, qty in items.items():
            if not _is_int(qty) or qty <= 0:
                raise DatasetError(
                    f"{where}: количество «{code}» должно быть целым числом больше 0"
                )
        parsed.append({"id": rid, "priority": r["priority"], "items": dict(items)})

    return dict(stock), parsed


# состояние сеанса

def natural_key(s: str):
    """R2 < R10: числовые части сравниваются как числа."""
    return [int(p) if p.isdigit() else p for p in re.split(r"(\d+)", s)]


@dataclass
class Req:
    id: str
    priority: int
    items: dict
    status: str = WAITING
    shortages: dict = field(default_factory=dict)


class Session:
    def __init__(self, stock: dict, requests: list[dict]):
        self.stock = dict(stock)
        self.requests = {r["id"]: Req(**r) for r in requests}
        self._allocate()

    def free_stock(self) -> dict:
        free = dict(self.stock)
        for r in self.requests.values():
            if r.status == RESERVED:
                for code, qty in r.items.items():
                    free[code] -= qty
        return free

    def _allocate(self) -> None:
        free = self.free_stock()
        queue = sorted(
            (r for r in self.requests.values() if r.status == WAITING),
            key=lambda r: (r.priority, natural_key(r.id)),
        )
        for r in queue:
            lack = {
                code: qty - free.get(code, 0)
                for code, qty in r.items.items()
                if qty > free.get(code, 0)
            }
            if lack:
                r.shortages = lack
            else:
                r.status, r.shortages = RESERVED, {}
                for code, qty in r.items.items():
                    free[code] -= qty

    def cancel(self, rid: str) -> None:
        r = self.requests.get(rid)
        if r is None:
            raise StateError("not_found", f"Заявка {rid} не найдена")
        if r.status != RESERVED:
            raise StateError(
                "not_reserved", f"У заявки {rid} нет действующего резерва — отменять нечего"
            )
        r.status, r.shortages = CANCELLED, {}
        self._allocate()

    def _sorted(self):
        return sorted(self.requests.values(), key=lambda r: natural_key(r.id))

    def export(self) -> dict:
        """Ровно тот формат, что в эталонах жюри."""
        return {
            "requests": [
                {"id": r.id, "status": r.status, "shortages": r.shortages}
                for r in self._sorted()
            ],
            "free_stock": self.free_stock(),
        }

    def snapshot(self, status: str | None = None, material: str | None = None) -> dict:
        rows = []
        for r in self._sorted():
            if status and r.status != status:
                continue
            if material and material not in r.items:
                continue
            rows.append(
                {"id": r.id, "priority": r.priority, "items": r.items,
                 "status": r.status, "shortages": r.shortages}
            )
        counts = {s: 0 for s in (RESERVED, WAITING, CANCELLED)}
        for r in self.requests.values():
            counts[r.status] += 1
        return {
            "loaded": True,
            "stock": self.stock,
            "free_stock": self.free_stock(),
            "summary": counts,
            "requests": rows,
        }
