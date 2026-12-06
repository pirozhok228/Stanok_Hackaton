import type { AppState, AuthResponse, AuthUser, MaterialQty, MountRequest, StockItem } from './types';

const BASE: string = import.meta.env.VITE_API_URL ?? '/api';
const TOKEN_KEY = 'rtk_reserve_token';

export const getStoredToken = (): string | null => localStorage.getItem(TOKEN_KEY);

export const setStoredToken = (token: string | null): void => {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
};

const authHeaders = (extra?: HeadersInit): HeadersInit => {
  const token = getStoredToken();
  return {
    ...(extra ?? {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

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

const readErrorMessage = async (res: Response, fallback: string): Promise<string> => {
  let message = fallback;
  try {
    const body = await res.json();
    message = body?.error?.message ?? body?.error ?? body?.message ?? message;
  } catch {
    /* тело не JSON */
  }
  return String(message);
};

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
    throw new Error(await readErrorMessage(res, `Ошибка сервера (${res.status})`));
  }
  const raw = (await res.json()) as RawSnapshot;
  return normalizeState(raw);
};

export const registerUser = async (
  username: string,
  password: string,
  displayName?: string,
): Promise<AuthResponse> => {
  const res = await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      username,
      password,
      display_name: displayName?.trim() || undefined,
    }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, `Ошибка регистрации (${res.status})`));
  }
  return (await res.json()) as AuthResponse;
};

export const loginUser = async (username: string, password: string): Promise<AuthResponse> => {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, `Ошибка входа (${res.status})`));
  }
  return (await res.json()) as AuthResponse;
};

export const getCurrentUser = async (): Promise<AuthUser | null> => {
  const token = getStoredToken();
  if (!token) return null;
  const res = await fetch(`${BASE}/auth/me`, {
    headers: authHeaders(),
  });
  if (res.status === 401) {
    setStoredToken(null);
    return null;
  }
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, `Ошибка проверки сессии (${res.status})`));
  }
  const data = (await res.json()) as { user: AuthUser };
  return data.user;
};

export const logoutUser = async (): Promise<void> => {
  try {
    await fetch(`${BASE}/auth/logout`, {
      method: 'POST',
      headers: authHeaders(),
    });
  } finally {
    setStoredToken(null);
  }
};

export const getState = async (): Promise<AppState> => {
  return parseSnapshot(await fetch(`${BASE}/state`, { headers: authHeaders() }));
};

export const importDataset = async (jsonText: string): Promise<AppState> => {
  const res = await fetch(`${BASE}/import`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
    body: jsonText,
  });
  return parseSnapshot(res);
};

export const cancelReservation = async (requestId: string): Promise<AppState> => {
  const res = await fetch(`${BASE}/requests/${encodeURIComponent(requestId)}/cancel`, {
    method: 'POST',
    headers: authHeaders(),
  });
  return parseSnapshot(res);
};

export const exportResult = async (): Promise<Blob> => {
  const res = await fetch(`${BASE}/export`, { headers: authHeaders() });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, `Не удалось выгрузить результат (${res.status})`));
  }
  return res.blob();
};