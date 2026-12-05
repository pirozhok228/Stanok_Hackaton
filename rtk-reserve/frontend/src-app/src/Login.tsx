import { useState } from 'react';
import type { FormEvent } from 'react';
import './Login.css';

export default function Login({ onLogin }: { onLogin: (name: string) => void }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (name.trim() !== 'dispatcher' || password !== 'demo2026') {
      setError('Неверный логин или пароль.'); return;
    }
    onLogin('Диспетчер');
  }
  return <main className="login-screen">
    <section className="login-intro"><span className="login-brand">РЕЗЕРВ / 01</span><h1>Материалы под контролем.</h1><p>Рабочее пространство диспетчера монтажных работ.</p><div className="login-features"><span>01 — Распределение по приоритету</span><span>02 — Контроль складских остатков</span><span>03 — Перераспределение резервов</span></div></section>
    <section className="login-panel"><form className="login-form" onSubmit={submit}><span className="login-kicker">РАБОЧЕЕ ПРОСТРАНСТВО</span><h2>Вход в систему</h2><p>Войдите, чтобы перейти к заявкам.</p><label htmlFor="login-name">Логин</label><input id="login-name" autoComplete="username" required value={name} onChange={e => {setName(e.target.value); setError('');}} placeholder="Введите логин"/><label htmlFor="login-password">Пароль</label><div className="login-password"><input id="login-password" type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={e => {setPassword(e.target.value); setError('');}} placeholder="Введите пароль"/><button type="button" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Скрыть' : 'Показать'}</button></div>{error && <p className="login-error" role="alert">{error}</p>}<button className="login-submit" type="submit">Войти →</button><div className="login-demo"><strong>Демонстрационный режим</strong><span>dispatcher / demo2026</span><button type="button" onClick={() => onLogin('Диспетчер')}>Войти без пароля для демонстрации</button></div></form></section>
  </main>;
}
