
"""Ядро: проверка входного файла и распределение материалов."""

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

STATUSES = (RESERVED, WAITING, CANCELLED)


class DatasetError(ValueError):
    """Ошибка проверки входного JSON-файла."""


class StateError(Exception):
    """Ошибка операции над текущим состоянием."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def parse_dataset(raw: bytes):
    """Преобразование JSON-файла в склад и список заявок."""

    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise DatasetError("Файл должен быть в кодировке UTF-8")

    try:
        data = json.loads(text)
    except json.JSONDecodeError as error:
        raise DatasetError(
            f"Некорректный JSON: {error.msg} "
            f"(строка {error.lineno}, столбец {error.colno})"
        )

    if not isinstance(data, dict):
        raise DatasetError("Корень файла должен быть объектом")

    for key in ("stock", "requests"):
        if key not in data:
            raise DatasetError(f"Нет обязательного поля «{key}»")

    # Проверка склада

    stock = data["stock"]

    if not isinstance(stock, dict):
        raise DatasetError("Поле stock должно быть объектом")

    if len(stock) > MAX_MATERIALS:
        raise DatasetError("Слишком много материалов")

    for code, quantity in stock.items():
        if not isinstance(code, str) or not code.strip():
            raise DatasetError("Некорректный код материала")

        if not _is_int(quantity) or quantity < 0:
            raise DatasetError(
                f"Некорректный остаток материала {code}"
            )

    # Проверка заявок

    requests_data = data["requests"]

    if not isinstance(requests_data, list):
        raise DatasetError("Поле requests должно быть списком")

    if len(requests_data) > MAX_REQUESTS:
        raise DatasetError("Слишком много заявок")

    parsed = []
    seen = set()
    reserved_totals = {}

    for index, request_data in enumerate(requests_data, 1):

        where = f"Заявка №{index}"

        if not isinstance(request_data, dict):
            raise DatasetError(f"{where}: ожидается объект")

        for key in ("id", "priority", "items"):
            if key not in request_data:
                raise DatasetError(f"{where}: отсутствует поле {key}")

        rid = request_data["id"]

        if not isinstance(rid, str) or not rid.strip():
            raise DatasetError(f"{where}: некорректный ID")

        if rid in seen:
            raise DatasetError(f"Заявка {rid}: повторяющийся ID")

        seen.add(rid)

        priority = request_data["priority"]

        if not _is_int(priority) or priority not in PRIORITIES:
            raise DatasetError(
                f"Заявка {rid}: некорректный приоритет"
            )

        items = request_data["items"]

        if not isinstance(items, dict) or not items:
            raise DatasetError(
                f"Заявка {rid}: items должен быть непустым объектом"
            )

        if len(items) > MAX_ITEMS_PER_REQUEST:
            raise DatasetError(
                f"Заявка {rid}: слишком много позиций"
            )

        for code, quantity in items.items():

            if not isinstance(code, str) or not code.strip():
                raise DatasetError(
                    f"Заявка {rid}: некорректный код материала"
                )

            if not _is_int(quantity) or quantity <= 0:
                raise DatasetError(
                    f"Заявка {rid}: количество должно быть "
                    "положительным целым числом"
                )

        # Поддержка файлов с сохранённым состоянием

        status = request_data.get("status", WAITING)

        if status not in STATUSES:
            raise DatasetError(
                f"Заявка {rid}: неизвестный статус {status}"
            )

        if status == RESERVED:
            for code, quantity in items.items():
                reserved_totals[code] = (
                    reserved_totals.get(code, 0) + quantity
                )

        parsed.append({
            "id": rid,
            "priority": priority,
            "items": dict(items),
            "status": status
        })

    # Проверка сохранённых резервов

    for code, quantity in reserved_totals.items():
        if quantity > stock.get(code, 0):
            raise DatasetError(
                f"Сохранённые резервы превышают остаток материала {code}"
            )

    return dict(stock), parsed


def natural_key(value: str):
    """Естественная сортировка: R2 перед R10."""

    return [
        int(part) if part.isdigit() else part
        for part in re.split(r"(\d+)", value)
    ]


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

        self.requests = {
            request_data["id"]: Req(
                id=request_data["id"],
                priority=request_data["priority"],
                items=request_data["items"],
                status=request_data.get("status", WAITING)
            )
            for request_data in requests
        }

        self._allocate()

    def free_stock(self) -> dict:
        """Расчёт свободных складских остатков."""

        free = dict(self.stock)

        for request_data in self.requests.values():

            if request_data.status == RESERVED:

                for code, quantity in request_data.items.items():
                    free[code] = free.get(code, 0) - quantity

        return free

    def _allocate(self) -> None:
        """Распределение материалов между ожидающими заявками."""

        free = self.free_stock()

        queue = sorted(
            (
                request_data
                for request_data in self.requests.values()
                if request_data.status == WAITING
            ),
            key=lambda request_data: (
                request_data.priority,
                natural_key(request_data.id)
            )
        )

        for request_data in queue:

            shortages = {
                code: quantity - free.get(code, 0)
                for code, quantity in request_data.items.items()
                if quantity > free.get(code, 0)
            }

            if shortages:
                request_data.shortages = shortages

            else:
                request_data.status = RESERVED
                request_data.shortages = {}

                for code, quantity in request_data.items.items():
                    free[code] -= quantity

    def cancel(self, rid: str) -> None:
        """Отмена резерва с повторным распределением."""

        request_data = self.requests.get(rid)

        if request_data is None:
            raise StateError(
                "not_found",
                f"Заявка {rid} не найдена"
            )

        if request_data.status != RESERVED:
            raise StateError(
                "not_reserved",
                f"У заявки {rid} нет действующего резерва"
            )

        request_data.status = CANCELLED
        request_data.shortages = {}

        self._allocate()

    def _sorted(self):
        return sorted(
            self.requests.values(),
            key=lambda request_data: natural_key(request_data.id)
        )

    def export(self) -> dict:
        """Экспорт полного состояния для повторной загрузки."""

        return {
            "stock": self.stock,
            "requests": [
                {
                    "id": request_data.id,
                    "priority": request_data.priority,
                    "items": request_data.items,
                    "status": request_data.status,
                    "shortages": request_data.shortages
                }
                for request_data in self._sorted()
            ]
        }

    def snapshot(
        self,
        status: str | None = None,
        material: str | None = None
    ) -> dict:

        rows = []

        for request_data in self._sorted():

            if status and request_data.status != status:
                continue

            if material and material not in request_data.items:
                continue

            rows.append({
                "id": request_data.id,
                "priority": request_data.priority,
                "items": request_data.items,
                "status": request_data.status,
                "shortages": request_data.shortages
            })

        counts = {
            RESERVED: 0,
            WAITING: 0,
            CANCELLED: 0
        }

        for request_data in self.requests.values():
            counts[request_data.status] += 1

        return {
            "loaded": True,
            "stock": self.stock,
            "free_stock": self.free_stock(),
            "summary": counts,
            "requests": rows
        }
