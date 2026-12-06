import { useState } from 'react';
import type { FormEvent } from 'react';
import * as api from './api';
import type { AuthUser } from './types';
import './Login.css';

type Mode = 'login' | 'register';

export default function Login({ onAuth }: { onAuth: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const switchMode = (nextMode: Mode) => {
    setMode(nextMode);
    setError('');
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const auth =
        mode === 'register'
          ? await api.registerUser(username, password, displayName)
          : await api.loginUser(username, password);
      api.setStoredToken(auth.token);
      onAuth(auth.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить запрос.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-screen">
      <section className="login-intro">
        <span className="login-brand">РЕЗЕРВ / 01</span>
        <h1>Материалы под контролем.</h1>
        <p>Рабочее пространство диспетчера монтажных работ.</p>
        <div className="login-features">
          <span>01 — Распределение по приоритету</span>
          <span>02 — Контроль складских остатков</span>
          <span>03 — Перераспределение резервов</span>
        </div>
      </section>

      <section className="login-panel">
        <form className="login-form" onSubmit={submit}>
          <span className="login-kicker">РАБОЧЕЕ ПРОСТРАНСТВО</span>

          <div className="auth-tabs" role="tablist" aria-label="Режим входа">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'is-active' : ''}`}
              onClick={() => switchMode('login')}
              disabled={submitting}
            >
              Вход
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-tab ${mode === 'register' ? 'is-active' : ''}`}
              onClick={() => switchMode('register')}
              disabled={submitting}
            >
              Регистрация
            </button>
          </div>

          <h2>{mode === 'login' ? 'Вход в систему' : 'Создание аккаунта'}</h2>
          <p>
            {mode === 'login'
              ? 'Войдите под своим аккаунтом, чтобы перейти к заявкам.'
              : 'Зарегистрируйте учётную запись диспетчера для работы с системой.'}
          </p>

          <label htmlFor="login-name">Логин</label>
          <input
            id="login-name"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setError('');
            }}
            placeholder="Например, ivan_disp"
            disabled={submitting}
          />

          {mode === 'register' && (
            <>
              <label htmlFor="login-display-name">Имя или должность (необязательно)</label>
              <input
                id="login-display-name"
                autoComplete="name"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setError('');
                }}
                placeholder="Например, Иван Петров"
                disabled={submitting}
              />
            </>
          )}

          <label htmlFor="login-password">Пароль</label>
          <div className="login-password">
            <input
              id="login-password"
              type={show ? 'text' : 'password'}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError('');
              }}
              placeholder={mode === 'register' ? 'Минимум 6 символов' : 'Введите пароль'}
              disabled={submitting}
            />
            <button type="button" onClick={() => setShow(!show)} aria-pressed={show} disabled={submitting}>
              {show ? 'Скрыть' : 'Показать'}
            </button>
          </div>

          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}

          <button className="login-submit" type="submit" disabled={submitting}>
            {submitting
              ? mode === 'register'
                ? 'Регистрация…'
                : 'Вход…'
              : mode === 'register'
                ? 'Зарегистрироваться →'
                : 'Войти →'}
          </button>
        </form>
      </section>
    </main>
  );
}