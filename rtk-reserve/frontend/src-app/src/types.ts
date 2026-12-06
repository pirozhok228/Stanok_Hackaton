export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface MaterialQty {
  code: string;
  qty: number;
}

export type RequestStatus = 'reserved' | 'waiting' | 'cancelled';

export interface MountRequest {
  id: string;
  priority: number;
  status: RequestStatus;
  items: MaterialQty[];
  deficit: MaterialQty[];
}

export interface StockItem {
  code: string;
  free: number;
  total?: number;
}

export interface AppState {
  requests: MountRequest[];
  stock: StockItem[];
}