export type RequestStatus = 'reserved' | 'waiting' | 'cancelled';

export interface MaterialQty {
  code: string;
  qty: number;
}

export interface MountRequest {
  id: string;
  priority: number;
  status: RequestStatus;
  /** Все позиции заявки */
  items: MaterialQty[];
  /** Чего не хватает (пусто у обеспеченных заявок) */
  deficit: MaterialQty[];
}

export interface StockItem {
  code: string;
  free: number;
  /** Необязательно: нужно только для полоски прогресса */
  total?: number;
}

export interface AppState {
  requests: MountRequest[];
  stock: StockItem[];
}
