import { useCallback, useEffect, useRef, useState } from 'react';
import { api, hasToken, setToken, type Me, type RecordSummary } from './api';
import { ApprovedList } from './ApprovedList';
import { Intake } from './Intake';
import { Review } from './Review';

export type Notice = { kind: 'success' | 'error' | 'info'; text: string } | null;
export type Notify = (kind: 'success' | 'error' | 'info', text: string) => void;

type DemoUser = { id: string; name: string; role: string };

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const on = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash.slice(1);
}

export function navigate(path: string) {
  window.location.hash = path;
}

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [health, setHealth] = useState<{ modelProvider: string; model: string | null; ruleVersion: string; policyDate: string } | null>(null);
  const route = useHashRoute();
  const mainRef = useRef<HTMLElement>(null);

  const notify: Notify = useCallback((kind, text) => setNotice({ kind, text }), []);

  useEffect(() => {
    api<typeof health>('/health').then(setHealth).catch(() => setHealth(null));
    if (hasToken()) api<Me>('/me').then(setMe).catch(() => setToken(null));
  }, []);

  // Move focus to the main region on navigation so keyboard and screen-reader users land on the new page.
  useEffect(() => {
    mainRef.current?.focus();
  }, [route]);

  if (!me) return <Login onLogin={setMe} notice={notice} notify={notify} />;

  const logout = async () => {
    await api('/session/logout', { method: 'POST' }).catch(() => undefined);
    setToken(null);
    setMe(null);
    navigate('/');
  };

  const recordMatch = route.match(/^\/records\/([\w-]+)$/);
  let page;
  if (recordMatch) page = <Review id={recordMatch[1]} me={me} notify={notify} policyDate={health?.policyDate ?? '2026-12-08'} />;
  else if (route === '/approved' && me.role === 'staff') page = <ApprovedList notify={notify} />;
  else if (route === '/submit') page = <Intake me={me} notify={notify} />;
  else page = <RecordList me={me} notify={notify} />;

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>Skip to content</a>
      <header className="top">
        <div>
          <strong>NewCo Vendor Network</strong>
          <span className="muted"> · Harbor Island</span>
        </div>
        <nav aria-label="Main">
          <a href="#/" aria-current={route === '/' ? 'page' : undefined}>{me.role === 'staff' ? 'Review queue' : 'My submissions'}</a>
          <a href="#/submit" aria-current={route === '/submit' ? 'page' : undefined}>Submit packet</a>
          {me.role === 'staff' && <a href="#/approved" aria-current={route === '/approved' ? 'page' : undefined}>Approved vendors</a>}
        </nav>
        <div className="who">
          <span>{me.name}</span>
          <button type="button" className="link" onClick={logout}>Sign out</button>
        </div>
      </header>
      {health && (
        <p className="modebar">
          AI mode: <strong>{health.modelProvider === 'fixture' ? 'Fixture (simulated, no model)' : `${health.modelProvider} · ${health.model ?? 'model not set'}`}</strong>
          {' · '}Extraction rules {health.ruleVersion} · Policy date {health.policyDate}
        </p>
      )}
      <div role="status" aria-live="polite" className={`notice ${notice ? notice.kind : ''}`}>
        {notice && (
          <>
            <span>{notice.text}</span>
            <button type="button" className="link" onClick={() => setNotice(null)} aria-label="Dismiss message">Dismiss</button>
          </>
        )}
      </div>
      <main id="main" ref={mainRef} tabIndex={-1}>
        {page}
      </main>
    </>
  );
}

function Login({ onLogin, notice, notify }: { onLogin: (m: Me) => void; notice: Notice; notify: Notify }) {
  const [users, setUsers] = useState<DemoUser[]>([]);
  useEffect(() => {
    api<DemoUser[]>('/demo-users').then(setUsers).catch(() => notify('error', 'Cannot reach the API. Is the server running on port 3001?'));
  }, [notify]);
  const pick = async (userId: string) => {
    try {
      const { token } = await api<{ token: string }>('/session', { method: 'POST', body: { userId } });
      setToken(token);
      onLogin(await api<Me>('/me'));
      navigate('/');
    } catch (e) {
      notify('error', (e as Error).message);
    }
  };
  return (
    <main className="login" id="main">
      <h1>NewCo Vendor Network</h1>
      <p>Demo sessions only. Choose who you are signing in as.</p>
      <div role="status" aria-live="polite" className={`notice ${notice?.kind ?? ''}`}>{notice?.text}</div>
      <ul className="userlist">
        {users.map((u) => (
          <li key={u.id}>
            <button type="button" onClick={() => pick(u.id)}>
              <span className={`badge ${u.role}`}>{u.role}</span> {u.name}
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

function RecordList({ me, notify }: { me: Me; notify: Notify }) {
  const [rows, setRows] = useState<RecordSummary[] | null>(null);
  useEffect(() => {
    api<RecordSummary[]>('/records').then(setRows).catch((e) => notify('error', e.message));
  }, [notify]);
  return (
    <section aria-labelledby="list-h">
      <h1 id="list-h">{me.role === 'staff' ? 'Review queue' : 'My submissions'}</h1>
      {rows === null ? (
        <p>Loading…</p>
      ) : rows.length === 0 ? (
        <p>
          Nothing here yet. <a href="#/submit">Submit a vendor packet</a>.
        </p>
      ) : (
        <table>
          <caption className="sr-only">Vendor records</caption>
          <thead>
            <tr>
              <th scope="col">Vendor</th>
              <th scope="col">Packet</th>
              <th scope="col">Category</th>
              <th scope="col">Status</th>
              {me.role === 'staff' && <th scope="col">Flags</th>}
              <th scope="col">Submitted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <a href={`#/records/${r.id}`}>{r.companyName ?? `Untitled (${r.vendorId})`}</a>
                </td>
                <td>{r.packetId ?? '—'}</td>
                <td>{r.serviceCategory ?? '—'}</td>
                <td>
                  <StatusBadge status={r.status} />
                </td>
                {me.role === 'staff' && <td>{r.openFlags}</td>}
                <td>{new Date(r.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function StatusBadge({ status }: { status: 'in_review' | 'approved' }) {
  return <span className={`badge ${status}`}>{status === 'approved' ? 'Approved' : 'In review'}</span>;
}
