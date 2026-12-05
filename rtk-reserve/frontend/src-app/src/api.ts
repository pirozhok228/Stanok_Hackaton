import type { AppState, MaterialQty, MountRequest, StockItem } from './types';

const BASE: string = import.meta.env.VITE_API_URL ?? '/api';

interface RawRequest {
  id: string;
  priority: number;
  status: 'reserved' | 'waiting' | 'cancelled';
  items?: Record<string, number> | MaterialQty[];
  shortages?: Record<string, number> | MaterialQty[];
  deficit?: Record<string, number> | MaterialQty[];
}

interface RawSnapshot {
  loaded?: boolean;
  stock?: Record<string, number> | StockItem[];
  free_stock?: Record<string, number>;
  requests?: RawRequest[];
  summary?: {
    reserved?: number;
    waiting?: number;
    cancelled?: number;
  };
}

const mapRecordToQtyList = (
  val: Record<string, number> | MaterialQty[] | undefined,
): MaterialQty[] => {
  if (!val) return [];
  if (Array.isArray(val)) {
    return val.filter((x) => x && typeof x.code === 'string');
  }
  return Object.entries(val)
    .filter(([, qty]) => typeof qty === 'number' && qty > 0)
    .map(([code, qty]) => ({ code, qty }));
};

const normalizeState = (raw: RawSnapshot): AppState => {
  const rawReqs = Array.isArray(raw.requests) ? raw.requests : [];
  const requests: MountRequest[] = rawReqs.map((r) => ({
    id: String(r.id),
    priority: Number(r.priority ?? 0),
    status: r.status ?? 'waiting',
    items: mapRecordToQtyList(r.items),
    deficit: mapRecordToQtyList(r.deficit ?? r.shortages),
  }));

  let stock: StockItem[] = [];
  if (Array.isArray(raw.stock)) {
    stock = raw.stock.filter((s) => s && typeof s.code === 'string');
  } else {
    const freeMap = raw.free_stock ?? raw.stock ?? {};
    const totalMap = raw.stock && !Array.isArray(raw.stock) ? raw.stock : freeMap;
    const codes = new Set([...Object.keys(freeMap), ...Object.keys(totalMap)]);
    stock = Array.from(codes).map((code) => ({
      code,
      free: Number(freeMap[code] ?? 0),
      total: typeof totalMap[code] === 'number' ? Number(totalMap[code]) : undefined,
    }));
  }

  return { requests, stock };
};

const parseSnapshot = async (res: Response): Promise<AppState> => {
  if (!res.ok) {
    let message = `Ошибка сервера (${res.status})`;
    try {
      const body = await res.json();
      message = body?.error?.message ?? body?.error ?? body?.message ?? message;
    } catch {
      /* тело не JSON */
    }
    throw new Error(String(message));
  }
  const raw = (await res.json()) as RawSnapshot;
  return normalizeState(raw);
};

export const getState = async (): Promise<AppState> => {
  return parseSnapshot(await fetch(`${BASE}/state`));
};

export const importDataset = async (jsonText: string): Promise<AppState> => {
  const res = await fetch(`${BASE}/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: jsonText,
  });
  return parseSnapshot(res);
};

export const cancelReservation = async (requestId: string): Promise<AppState> => {
  const res = await fetch(`${BASE}/requests/${encodeURIComponent(requestId)}/cancel`, {
    method: 'POST',
  });
  return parseSnapshot(res);
};

export const exportResult = async (): Promise<Blob> => {
  const res = await fetch(`${BASE}/export`);
  if (!res.ok) throw new Error(`Не удалось выгрузить результат (${res.status})`);
  return res.blob();
};