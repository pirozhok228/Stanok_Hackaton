import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import {
  Cable,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  Clock,
  CloudUpload,
  Download,
  FileText,
  Layers,
  Package,
  Paperclip,
  Plug,
  RefreshCw,
  Router,
  Search,
  TriangleAlert,
  X,
} from 'lucide-react';
import './App.css';
import Login from './Login';
import './DashboardUpgrade.css';
import * as api from './api';
import type { AppState, AuthUser, MaterialQty, MountRequest, StockItem } from './types';

type Filter = 'all' | 'reserved' | 'waiting' | 'cancelled';

interface Redistribution {
  date: string;
  time: string;
  text: string;
}

const DEFAULT_REDISTRIBUTION_TEXT =
  'После отмены резерва материалы автоматически перейдут следующей заявке по приоритету.';

/* ---------- утилиты ---------- */

const formatItems = (items: MaterialQty[]) =>
  (Array.isArray(items) ? items : []).map((i) => `${i.code} × ${i.qty}`).join(', ');

const plural = (n: number, one: string, few: string, many: string): string => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

const materialIcon = (code: string): ReactNode => {
  switch (code.toUpperCase()) {
    case 'CORD':
      return <Cable size={28} />;
    case 'ONT':
      return <Router size={28} />;
    case 'ADAPTER':
      return <Plug size={28} />;
    default:
      return <Package size={28} />;
  }
};

const downloadBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
};

/* ---------- мелкие компоненты ---------- */

interface SummaryCardProps {
  tone: 'blue' | 'green' | 'orange' | 'violet';
  icon: ReactNode;
  label: string;
  value: number;
  unit?: string;
}

const SummaryCard = ({ tone, icon, label, value, unit }: SummaryCardProps) => {
  return (
    <div className="card summary-card">
      <div className={`summary-icon tone-${tone}`}>{icon}</div>
      <div>
        <div className="summary-label">{label}</div>
        <div className={`summary-value value-${tone}`}>
          {value}
          {unit && <span className="summary-unit">{unit}</span>}
        </div>
      </div>
    </div>
  );
};

interface UploadZoneProps {
  fileName: string | null;
  busy: boolean;
  onFile: (file: File) => void;
}

const UploadZone = ({ fileName, busy, onFile }: UploadZoneProps) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFile(file);
  };

  return (
    <div
      className={`upload card-dashed ${dragging ? 'is-dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <CloudUpload size={44} strokeWidth={1.5} className="upload-icon" />
      <div className="upload-text">
        <div className="upload-title">Загрузить набор данных</div>
        <div className="upload-hint">Перетащите JSON-файл или выберите на компьютере</div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
      <button className="btn btn-outline" onClick={() => inputRef.current?.click()} disabled={busy}>
        <Paperclip size={18} />
        Выбрать файл
      </button>
      {fileName && (
        <div className="upload-done">
          <CircleCheck size={28} />
          <div>
            <div className="upload-done-label">Файл загружен:</div>
            <div className="upload-done-name">{fileName}</div>
          </div>
        </div>
      )}
    </div>
  );
};

interface RequestsTableProps {
  requests: MountRequest[];
  busy: boolean;
  onCancel: (id: string) => void;
}

const RequestsTable = ({ requests, busy, onCancel }: RequestsTableProps) => {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const safeRequests = Array.isArray(requests) ? requests : [];

  const counts = useMemo(
    () => ({
      all: safeRequests.length,
      reserved: safeRequests.filter((r) => r?.status === 'reserved').length,
      waiting: safeRequests.filter((r) => r?.status === 'waiting').length,
      cancelled: safeRequests.filter((r) => r?.status === 'cancelled').length,
    }),
    [safeRequests],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return safeRequests.filter(
      (r) =>
        r &&
        (filter === 'all' || r.status === filter) &&
        (q === '' || String(r.id ?? '').toLowerCase().includes(q)),
    );
  }, [safeRequests, filter, query]);

  const tabs: { key: Filter; label: string }[] = [
    { key: 'all', label: 'Все' },
    { key: 'reserved', label: 'Обеспечены' },
    { key: 'waiting', label: 'Ожидают' },
    { key: 'cancelled', label: 'Отменены' },
  ];

  return (
    <section className="card panel">
      <h2 className="panel-title">Заявки на монтаж</h2>

      <div className="toolbar">
        <div className="tabs" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={filter === t.key}
              className={`tab tab-${t.key} ${filter === t.key ? 'is-active' : ''}`}
              onClick={() => setFilter(t.key)}
            >
              {t.label} <span className="tab-count">{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <label className="search">
          <Search size={18} />
          <input
            type="search"
            placeholder="Поиск по номеру заявки…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Заявка</th>
              <th>Приоритет</th>
              <th>Материалы</th>
              <th>Статус</th>
              <th>Действие</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} className="table-empty">
                  Заявки не найдены. Измените фильтр или запрос.
                </td>
              </tr>
            )}
            {visible.map((r) => {
              const waiting = r.status === 'waiting';
              const cancelled = r.status === 'cancelled';
              const isOpen = openId === r.id;
              const deficit = Array.isArray(r.deficit) ? r.deficit : [];
              return (
                <RowGroup key={r.id}>
                  <tr>
                    <td>
                      <span className="req-id">
                        <span className={`dot dot-${r.status}`} />
                        {r.id}
                      </span>
                    </td>
                    <td className="center">{r.priority}</td>
                    <td>
                      {waiting && deficit.length > 0 ? (
                        <div className="deficit">
                          <span>Не хватает:</span>
                          <span>{formatItems(deficit)}</span>
                        </div>
                      ) : (
                        formatItems(r.items)
                      )}
                    </td>
                    <td>
                      {waiting ? (
                        <span className="badge badge-waiting">
                          <Clock size={16} /> Ожидает
                        </span>
                      ) : cancelled ? (
                        <span className="badge badge-cancelled">
                          <X size={16} /> Отменена
                        </span>
                      ) : (
                        <span className="badge badge-reserved">
                          <CircleCheck size={16} /> Обеспечена
                        </span>
                      )}
                    </td>
                    <td className="action">
                      {waiting ? (
                        <button
                          className="btn btn-small btn-outline-dark"
                          onClick={() => setOpenId(isOpen ? null : r.id)}
                        >
                          {isOpen ? 'Скрыть' : 'Подробнее'}
                        </button>
                      ) : cancelled ? (
                        <span className="cancelled-action">—</span>
                      ) : (
                        <button
                          className="btn btn-small btn-outline-danger"
                          disabled={busy}
                          onClick={() => onCancel(r.id)}
                        >
                          Отменить резерв
                        </button>
                      )}
                    </td>
                  </tr>
                  {waiting && isOpen && (
                    <tr className="details-row">
                      <td colSpan={5}>
                        <div className="details">
                          <div>
                            <div className="details-label">В заявке</div>
                            <div>{formatItems(r.items)}</div>
                          </div>
                          <div>
                            <div className="details-label">Не хватает</div>
                            <div className="details-chips">
                              {deficit.map((d) => (
                                <span key={d.code} className="chip-danger">
                                  {d.code} × {d.qty}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </RowGroup>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="table-footer">
        Показано {visible.length} из {safeRequests.length}{' '}
        {plural(safeRequests.length, 'заявки', 'заявок', 'заявок')}
      </div>
    </section>
  );
};

/** Нужен, чтобы вернуть две строки <tr> с одним key */
const RowGroup = ({ children }: { children: ReactNode }) => {
  return <>{children}</>;
};

const StockPanel = ({ stock }: { stock: StockItem[] }) => {
  const safeStock = Array.isArray(stock) ? stock : [];
  const maxTotal = Math.max(1, ...safeStock.map((s) => s.total ?? s.free));
  return (
    <section className="card panel">
      <div className="stock-head">
        <h2 className="panel-title">Свободные остатки</h2>
        <span className="select">Склад № 1</span>
      </div>
      <div className="stock-cols">
        <span>Материал</span>
        <span>Остаток</span>
      </div>
      <ul className="stock-list">
        {safeStock.map((s) => {
          const total = s.total ?? maxTotal;
          const pct = s.free > 0 ? Math.max(8, Math.min(100, (s.free / total) * 100)) : 0;
          return (
            <li key={s.code} className="stock-row">
              <span className="stock-icon">{materialIcon(s.code)}</span>
              <span className="stock-code">{s.code}</span>
              <span className="progress">
                <span className="progress-bar" style={{ width: `${pct}%` }} />
              </span>
              <span className={`stock-qty ${s.free > 0 ? 'is-positive' : ''}`}>{s.free} шт</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

const RedistributionCard = ({ info }: { info: Redistribution | null }) => {
  return (
    <section className="card redistribution">
      <div className="redistribution-icon">
        <RefreshCw size={22} />
      </div>
      <div>
        <h3 className="redistribution-title">Последнее перераспределение</h3>
        <p className="redistribution-text">{info?.text ?? DEFAULT_REDISTRIBUTION_TEXT}</p>
        {info && (
          <p className="redistribution-meta">
            Дата: {info.date} · Время: {info.time}
          </p>
        )}
      </div>
    </section>
  );
};

/* ---------- приложение ---------- */

const App = () => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [pendingCancel, setPendingCancel] = useState<string | null>(null);
  const [data, setData] = useState<AppState | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [redistribution, setRedistribution] = useState<Redistribution | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  useEffect(() => {
    api
      .getCurrentUser()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setAuthChecking(false));
  }, []);

  const handleAuth = (nextUser: AuthUser) => {
    setUser(nextUser);
    setError(null);
  };

  const logout = () => {
    void api.logoutUser().finally(() => {
      setUser(null);
      setPendingCancel(null);
      setData(null);
      setFileName(null);
    });
  };

  const apply = useCallback((next: AppState, text?: string) => {
    const now = new Date();
    setData(next);
    setUpdatedAt(now);
    if (text) {
      setRedistribution({
        date: now.toLocaleDateString('ru-RU'),
        time: now.toLocaleTimeString('ru-RU'),
        text,
      });
    }
  }, []);

  // Если на сервере уже есть набор, показываем его сразу после проверки входа.
  useEffect(() => {
    if (!user) return;
    api
      .getState()
      .then((s) => {
        if (Array.isArray(s?.requests) && s.requests.length) apply(s);
      })
      .catch(() => undefined);
  }, [user, apply]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Что-то пошло не так. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (file: File) =>
    run(async () => {
      const text = await file.text();
      const next = await api.importDataset(text);
      setFileName(file.name);
      apply(next, 'Набор данных загружен, материалы распределены по приоритету.');
    });

  const handleCancel = (id: string) => {
    setPendingCancel(null);
    void run(async () => {
      const prev = data;
      const next = await api.cancelReservation(id);
      const prevReqs = Array.isArray(prev?.requests) ? prev.requests : [];
      const wasWaiting = new Set(prevReqs.filter((r) => r.status === 'waiting').map((r) => r.id));
      const nextReqs = Array.isArray(next?.requests) ? next.requests : [];
      const gained = nextReqs.filter((r) => r.status === 'reserved' && wasWaiting.has(r.id)).map((r) => r.id);
      const text =
        gained.length > 0
          ? `Резерв ${id} отменён. Новый резерв: ${gained.join(', ')}.`
          : `Резерв ${id} отменён. Ожидающих заявок, которым хватает материалов, нет.`;
      apply(next, text);
    });
  };

  const handleRefresh = () => run(async () => apply(await api.getState()));

  const handleDownload = () =>
    run(async () => {
      downloadBlob(await api.exportResult(), 'result.json');
    });

  const requests = Array.isArray(data?.requests) ? data.requests : [];
  const stock = Array.isArray(data?.stock) ? data.stock : [];
  const reserved = requests.filter((r) => r?.status === 'reserved').length;
  const waiting = requests.filter((r) => r?.status === 'waiting').length;
  const freePositions = stock.filter((s) => Number(s?.free ?? 0) > 0).length;
  const cancelled = requests.filter((r) => r?.status === 'cancelled').length;

  if (authChecking) return null;
  if (!user) return <Login onAuth={handleAuth} />;

  return (
    <div className="page">
      <header className="header">
        <div>
          <h1 className="title">Панель диспетчера</h1>
          <p className="subtitle">Распределение материалов по монтажным заявкам</p>
        </div>
        <div className="header-right">
          <div className="file-pill">
            <FileText size={22} />
            <span>{fileName ?? 'Файл не выбран'}</span>
            <ChevronDown size={16} />
          </div>
          <div className="status">
            <span className="status-dot" />
            {updatedAt ? `Обновлено в ${updatedAt.toLocaleTimeString('ru-RU')}` : 'Ожидает данные'}
          </div>
          <div className="operator">
            <div className="avatar" aria-hidden="true">
              {(user.display_name || user.username).slice(0, 1).toUpperCase()}
            </div>
            <div>
              <strong>{user.display_name}</strong>
              <button className="logout" onClick={logout} disabled={busy}>
                Выйти
              </button>
            </div>
          </div>
        </div>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          <TriangleAlert size={20} />
          <span>{error}</span>
          <button className="icon-btn" aria-label="Закрыть" onClick={() => setError(null)}>
            <X size={18} />
          </button>
        </div>
      )}

      <section className="summary">
        <SummaryCard tone="blue" icon={<ClipboardList size={30} />} label="Всего заявок" value={requests.length} />
        <SummaryCard tone="green" icon={<CircleCheck size={30} />} label="Обеспечено" value={reserved} />
        <SummaryCard tone="orange" icon={<Clock size={30} />} label="Ожидают" value={waiting} />
        <SummaryCard tone="violet" icon={<X size={16} />} label="Отменено" value={cancelled} />
        <SummaryCard
          tone="violet"
          icon={<Layers size={30} />}
          label="Свободные позиции"
          value={freePositions}
          unit={plural(freePositions, 'позиция', 'позиции', 'позиций')}
        />
      </section>

      <UploadZone fileName={fileName} busy={busy} onFile={handleFile} />

      {data ? (
        <div className="layout">
          <RequestsTable requests={requests} busy={busy} onCancel={setPendingCancel} />
          <div className="side">
            <StockPanel stock={stock} />
            <RedistributionCard info={redistribution} />
          </div>
        </div>
      ) : (
        <div className="card empty">
          <h2>Начните с загрузки файла</h2>
          <p>Выберите JSON с заявками и остатками, и здесь появится распределение материалов.</p>
        </div>
      )}

      <div className="actions">
        <button className="btn btn-primary" onClick={handleDownload} disabled={!data || busy}>
          <Download size={20} />
          Скачать результат JSON
        </button>
        <button className="btn btn-outline" onClick={handleRefresh} disabled={busy}>
          <RefreshCw size={18} className={busy ? 'spin' : ''} />
          Обновить данные
        </button>
      </div>

      {pendingCancel && (
        <div
          className="cancel-overlay"
          onClick={() => setPendingCancel(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setPendingCancel(null);
          }}
        >
          <section
            className="cancel-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="cancel-title">Отменить резерв {pendingCancel}?</h2>
            <p>Материалы вернутся на склад и будут перераспределены среди ожидающих заявок.</p>
            <div className="cancel-buttons">
              <button autoFocus className="btn btn-outline" onClick={() => setPendingCancel(null)}>
                Назад
              </button>
              <button className="btn btn-primary" onClick={() => handleCancel(pendingCancel)} disabled={busy}>
                Отменить резерв
              </button>
            </div>
          </section>
        </div>
      )}
      <footer className="footer">Резерв создаётся только на всю заявку · Приоритет 1 → 2 → 3</footer>
    </div>
  );
};

export default App;