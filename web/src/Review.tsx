import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiError, api, CATEGORIES, changedPaths, flatten, formatPrice, show,
  type Credential, type Me, type PricingItem, type RecordDetail, type Run, type VendorDraft,
} from './api';
import { StatusBadge, type Notify } from './App';

const SCALARS = [
  ['companyName', 'Company'],
  ['contactName', 'Contact name'],
  ['contactEmail', 'Contact email'],
  ['contactPhone', 'Contact phone'],
  ['serviceDescription', 'Services described'],
  ['availability', 'Availability'],
] as const;

export function Review({ id, me, notify, policyDate }: { id: string; me: Me; notify: Notify; policyDate: string }) {
  const [rec, setRec] = useState<RecordDetail | null>(null);
  const [draft, setDraft] = useState<VendorDraft | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [highlight, setHighlight] = useState<string | null>(null);
  const [missingReasons, setMissingReasons] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<RecordDetail>(`/records/${id}`);
      setRec(r);
      setDraft(structuredClone(r.canonical));
      setReasons({});
      setMissingReasons([]);
    } catch (e) {
      notify('error', (e as Error).message);
    }
  }, [id, notify]);
  useEffect(() => {
    load();
  }, [load]);

  const changed = useMemo(() => (rec && draft ? changedPaths(rec.canonical, draft) : []), [rec, draft]);
  const credentialChanges = useMemo(
    () => (rec && draft ? draft.credentials.some((c, i) => c.reviewStatus !== rec.canonical.credentials[i]?.reviewStatus) : false),
    [rec, draft],
  );
  const dirty = changed.length > 0 || credentialChanges;

  if (!rec || !draft) return <p>Loading…</p>;

  const run = rec.runs?.find((r) => r.id === rec.currentRunId);
  const aiValues = run ? flatten(run.draft) : new Map<string, unknown>();
  const locked = me.role !== 'staff' || rec.status === 'approved';

  if (me.role === 'vendor') return <VendorView rec={rec} />;

  const update = (fn: (d: VendorDraft) => void) => {
    const next = structuredClone(draft);
    fn(next);
    setDraft(next);
  };

  const save = async () => {
    const missing = changed.filter((p) => !reasons[p]?.trim());
    setMissingReasons(missing);
    if (missing.length) {
      notify('error', `Add a reason for each changed field (${missing.length} missing).`);
      document.getElementById(`reason-${missing[0]}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const body = { canonical: draft, reasons: Object.fromEntries(changed.map((p) => [p, reasons[p]])) };
      const r = await api<RecordDetail>(`/records/${id}/review`, { method: 'PUT', body });
      setRec(r);
      setDraft(structuredClone(r.canonical));
      setReasons({});
      notify('success', `Review saved${changed.length ? ` with ${changed.length} correction${changed.length > 1 ? 's' : ''}` : ''}.`);
    } catch (e) {
      notify('error', `Save failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    setBusy(true);
    try {
      const r = await api<RecordDetail>(`/records/${id}/approve`, { method: 'POST' });
      setRec(r);
      setDraft(structuredClone(r.canonical));
      notify('success', `${r.canonical.companyName.value ?? 'Vendor'} approved and added to the approved-vendor list.`);
    } catch (e) {
      const blockers = e instanceof ApiError ? (e.details?.blockers as string[] | undefined) : undefined;
      notify('error', blockers ? `Approval blocked: ${blockers.join('; ')}` : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const reasonField = (path: string) =>
    changed.includes(path) ? (
      <label className="reason">
        Reason for change <span aria-hidden="true">*</span>
        <input
          id={`reason-${path}`}
          value={reasons[path] ?? ''}
          onChange={(e) => setReasons({ ...reasons, [path]: e.target.value })}
          aria-invalid={missingReasons.includes(path)}
          required
          placeholder="Why is the AI suggestion wrong?"
        />
      </label>
    ) : null;

  const suggestion = (path: string, source: string | null) => (
    <p className="suggestion">
      AI suggested: <strong>{show(aiValues.get(path))}</strong>
      {source ? (
        <>
          {' '}· source{' '}
          <button type="button" className="link" onClick={() => setHighlight(source)} aria-label={`Highlight source in packet: ${source}`}>
            “{source}”
          </button>
        </>
      ) : (
        ' · no source in packet'
      )}
    </p>
  );

  return (
    <article aria-labelledby="rec-h">
      <header className="rec-head">
        <h1 id="rec-h">{rec.canonical.companyName.value ?? 'Untitled vendor'}</h1>
        <StatusBadge status={rec.status} />
        {run && <RunBadge run={run} />}
      </header>

      <div className="review-grid">
        <section aria-labelledby="src-h" className="panel source">
          <h2 id="src-h">Original packet {rec.packetId && <span className="muted">({rec.packetId})</span>}</h2>
          <p className="muted">{rec.sourceType} · stored unchanged · treated as untrusted text</p>
          <SourceText text={rec.sourceText} highlight={highlight} />
          <h2>Flags</h2>
          {rec.canonical.flags.length === 0 ? (
            <p>No flags.</p>
          ) : (
            <ul className="flags">
              {rec.canonical.flags.map((f, i) => (
                <li key={i} className={`flag ${f.severity}`}>
                  <span className="badge">{f.severity}</span> {f.message}
                  {f.source && (
                    <button type="button" className="link" onClick={() => setHighlight(f.source!)}>
                      show source
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <form className="panel" aria-labelledby="fields-h" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <h2 id="fields-h">Reviewed record</h2>
          <fieldset disabled={locked} className="stack">
            {SCALARS.map(([key, label]) => (
              <div key={key} className="field">
                <label>
                  {label}
                  <input
                    value={draft[key].value ?? ''}
                    onChange={(e) => update((d) => { d[key].value = e.target.value || null; })}
                    onFocus={() => setHighlight(draft[key].source)}
                  />
                </label>
                {suggestion(key, run?.draft[key].source ?? null)}
                {reasonField(key)}
              </div>
            ))}
            <div className="field">
              <label>
                Service category
                <select
                  value={draft.serviceCategory.value ?? ''}
                  onChange={(e) => update((d) => { d.serviceCategory.value = (e.target.value || null) as VendorDraft['serviceCategory']['value']; })}
                  onFocus={() => setHighlight(draft.serviceCategory.source)}
                >
                  <option value="">Not set</option>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              {suggestion('serviceCategory', run?.draft.serviceCategory.source ?? null)}
              {reasonField('serviceCategory')}
            </div>
            <div className="field">
              <label>
                Service areas (comma separated)
                <input
                  value={(draft.serviceAreas.value ?? []).join(', ')}
                  onChange={(e) => update((d) => {
                    const v = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
                    d.serviceAreas.value = v.length ? v : null;
                  })}
                  onFocus={() => setHighlight(draft.serviceAreas.source)}
                />
              </label>
              {suggestion('serviceAreas', run?.draft.serviceAreas.source ?? null)}
              {reasonField('serviceAreas')}
            </div>

            <h3>Pricing</h3>
            {draft.pricing.map((p, i) => (
              <PricingEditor
                key={i}
                index={i}
                item={p}
                ai={run?.draft.pricing[i]}
                onChange={(fn) => update((d) => fn(d.pricing[i]))}
                onRemove={() => update((d) => { d.pricing.splice(i, 1); })}
                onFocus={() => setHighlight(p.source)}
                reasonField={reasonField}
                changed={changed}
              />
            ))}
            <button
              type="button"
              className="secondary"
              onClick={() => update((d) => {
                d.pricing.push({ service: '', kind: 'rate', basis: 'quote_required', qualifier: null, amount: null, amountMax: null, currency: 'USD', minimum: null, conditions: [], effectiveDate: null, source: 'Added by reviewer' });
              })}
            >
              Add pricing item
            </button>

            <h3>Insurance and license evidence</h3>
            <p className="muted">Receiving a reference is not verification. Mark verified only after checking the evidence. Policy date {policyDate}.</p>
            {draft.credentials.map((c, i) => (
              <CredentialEditor key={i} index={i} cred={c} policyDate={policyDate} onChange={(fn) => update((d) => fn(d.credentials[i]))} onFocus={() => setHighlight(c.source)} reasonField={reasonField} />
            ))}
            <button
              type="button"
              className="secondary"
              onClick={() => update((d) => { d.credentials.push({ kind: 'insurance', reference: null, expiresOn: null, source: 'Added by reviewer', reviewStatus: 'unreviewed' }); })}
            >
              Add evidence
            </button>
          </fieldset>

          {!locked && (
            <div className="actions">
              <button type="submit" disabled={busy || !dirty}>Save review</button>
              <button type="button" className="secondary" disabled={busy || !dirty} onClick={load}>Discard changes</button>
              {dirty && <span className="muted">{changed.length} field change(s) unsaved</span>}
            </div>
          )}
        </form>
      </div>

      <section aria-labelledby="appr-h" className="panel">
        <h2 id="appr-h">Approval</h2>
        {rec.status === 'approved' ? (
          <p>Approved by {rec.approvedBy} on {new Date(rec.approvedAt!).toLocaleString()}. The record is locked.</p>
        ) : rec.approvalCheck?.eligible ? (
          <p className="ok">All policy requirements are met on the saved record.</p>
        ) : (
          <>
            <p>Approval is blocked by policy until these are resolved on the saved record:</p>
            <ul>{rec.approvalCheck?.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          </>
        )}
        {rec.status !== 'approved' && (
          <button type="button" onClick={approve} disabled={busy || dirty || !rec.approvalCheck?.eligible} aria-describedby="appr-help">
            Approve vendor
          </button>
        )}
        {rec.status !== 'approved' && dirty && <p id="appr-help" className="muted">Save or discard your changes before approving.</p>}
      </section>

      <Corrections rec={rec} />
      <Runs rec={rec} onRerun={load} notify={notify} />
    </article>
  );
}

function SourceText({ text, highlight }: { text: string; highlight: string | null }) {
  const h = highlight?.replace(/[.;,]+$/, '');
  const idx = h ? text.indexOf(h) : -1;
  if (!h || idx < 0) return <blockquote className="packet">{text}</blockquote>;
  return (
    <blockquote className="packet">
      {text.slice(0, idx)}
      <mark>{text.slice(idx, idx + h.length)}</mark>
      {text.slice(idx + h.length)}
    </blockquote>
  );
}

function RunBadge({ run }: { run: Run }) {
  if (run.mode === 'fixture') return <span className="badge simulated" title="Deterministic rules, no model call">SIMULATED · fixture rules {run.ruleVersion}</span>;
  if (run.mode === 'model') return <span className="badge model">AI draft · {run.provider} {run.model} · rules {run.ruleVersion}</span>;
  return <span className="badge manual">Manual entry{run.error ? ' · AI unavailable' : ''}</span>;
}

function PricingEditor({
  index, item, ai, onChange, onRemove, onFocus, reasonField, changed,
}: {
  index: number;
  item: PricingItem;
  ai?: PricingItem;
  onChange: (fn: (p: PricingItem) => void) => void;
  onRemove: () => void;
  onFocus: () => void;
  reasonField: (path: string) => React.ReactNode;
  changed: string[];
}) {
  const p = `pricing[${index}]`;
  const num = (v: string) => (v === '' ? null : Number(v));
  return (
    <fieldset className="pricing" onFocus={onFocus}>
      <legend>
        {item.service || 'New item'} · <span className="muted">{formatPrice(item)}</span>
      </legend>
      <p className="suggestion">Source: “{item.source}”{ai && <> · AI suggested: {formatPrice(ai)}</>}</p>
      <div className="row">
        <label>Service<input value={item.service} onChange={(e) => onChange((x) => { x.service = e.target.value; })} /></label>
        <label>
          Kind
          <select value={item.kind} onChange={(e) => onChange((x) => { x.kind = e.target.value as PricingItem['kind']; })}>
            <option value="rate">Rate</option>
            <option value="fee">Fee</option>
          </select>
        </label>
        <label>
          Basis
          <select value={item.basis} onChange={(e) => onChange((x) => { x.basis = e.target.value as PricingItem['basis']; if (x.basis === 'quote_required') { x.amount = null; x.amountMax = null; x.qualifier = null; } })}>
            <option value="hourly">Hourly</option>
            <option value="per_visit">Per visit</option>
            <option value="flat">Flat</option>
            <option value="quote_required">Quote required</option>
          </select>
        </label>
        <label>
          Qualifier
          <select value={item.qualifier ?? ''} disabled={item.basis === 'quote_required'} onChange={(e) => onChange((x) => { x.qualifier = (e.target.value || null) as PricingItem['qualifier']; })}>
            <option value="">None</option>
            <option value="fixed">Fixed</option>
            <option value="starting_at">Starting at</option>
            <option value="estimate_range">Estimate range</option>
          </select>
        </label>
      </div>
      <div className="row">
        <label>Amount (USD)<input type="number" min={0} step="0.01" value={item.amount ?? ''} disabled={item.basis === 'quote_required'} onChange={(e) => onChange((x) => { x.amount = num(e.target.value); })} /></label>
        <label>Max (USD, ranges)<input type="number" min={0} step="0.01" value={item.amountMax ?? ''} disabled={item.basis === 'quote_required'} onChange={(e) => onChange((x) => { x.amountMax = num(e.target.value); })} /></label>
        <label>Minimum<input value={item.minimum ?? ''} onChange={(e) => onChange((x) => { x.minimum = e.target.value || null; })} /></label>
        <label>Effective date<input type="date" value={item.effectiveDate ?? ''} onChange={(e) => onChange((x) => { x.effectiveDate = e.target.value || null; })} /></label>
      </div>
      <label>
        Conditions (one per line)
        <textarea rows={2} value={item.conditions.join('\n')} onChange={(e) => onChange((x) => { x.conditions = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean); })} />
      </label>
      {(['service', 'kind', 'basis', 'qualifier', 'amount', 'amountMax', 'minimum', 'conditions', 'effectiveDate'] as const)
        .map((k) => `${p}.${k}`)
        .filter((path) => changed.includes(path))
        .map((path) => (
          <div key={path}>
            <span className="muted">{path}</span>
            {reasonField(path)}
          </div>
        ))}
      <button type="button" className="link danger" onClick={onRemove}>Remove pricing item</button>
    </fieldset>
  );
}

function CredentialEditor({
  index, cred, policyDate, onChange, onFocus, reasonField,
}: {
  index: number;
  cred: Credential;
  policyDate: string;
  onChange: (fn: (c: Credential) => void) => void;
  onFocus: () => void;
  reasonField: (path: string) => React.ReactNode;
}) {
  const state = !cred.expiresOn ? 'no expiry date' : cred.expiresOn >= policyDate ? 'unexpired' : 'EXPIRED';
  const p = `credentials[${index}]`;
  return (
    <fieldset className="pricing" onFocus={onFocus}>
      <legend>
        {cred.kind === 'license' ? 'License' : 'Insurance'} {cred.reference ?? ''} · <span className={state === 'unexpired' ? 'ok' : 'bad'}>{state}</span>
      </legend>
      {cred.source && <p className="suggestion">Source: “{cred.source}”</p>}
      <div className="row">
        <label>
          Type
          <select value={cred.kind} onChange={(e) => onChange((c) => { c.kind = e.target.value as Credential['kind']; })}>
            <option value="insurance">Insurance</option>
            <option value="license">License</option>
          </select>
        </label>
        <label>Reference<input value={cred.reference ?? ''} onChange={(e) => onChange((c) => { c.reference = e.target.value || null; })} /></label>
        <label>Expires on<input type="date" value={cred.expiresOn ?? ''} onChange={(e) => onChange((c) => { c.expiresOn = e.target.value || null; })} /></label>
        <label>
          Staff review
          <select value={cred.reviewStatus} onChange={(e) => onChange((c) => { c.reviewStatus = e.target.value as Credential['reviewStatus']; })}>
            <option value="unreviewed">Not reviewed</option>
            <option value="verified">Evidence verified</option>
            <option value="rejected">Evidence rejected</option>
          </select>
        </label>
      </div>
      {cred.reviewedBy && <p className="muted">Reviewed by {cred.reviewedBy} at {new Date(cred.reviewedAt!).toLocaleString()}</p>}
      {(['kind', 'reference', 'expiresOn'] as const).map((k) => <div key={k}>{reasonField(`${p}.${k}`)}</div>)}
    </fieldset>
  );
}

function Corrections({ rec }: { rec: RecordDetail }) {
  if (!rec.corrections?.length) return null;
  return (
    <section aria-labelledby="cor-h" className="panel">
      <h2 id="cor-h">Reviewer corrections</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">AI suggestion</th>
            <th scope="col">Corrected</th>
            <th scope="col">Source</th>
            <th scope="col">Reason</th>
            <th scope="col">By / when</th>
          </tr>
        </thead>
        <tbody>
          {rec.corrections.map((c) => (
            <tr key={c.id}>
              <td>{c.fieldPath}</td>
              <td>{show(c.original)}</td>
              <td>{show(c.corrected)}</td>
              <td>{c.source ? `“${c.source}”` : '—'}</td>
              <td>{c.reason}</td>
              <td>{c.actorId}<br />{new Date(c.createdAt).toLocaleString()} · rules {c.ruleVersion ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Runs({ rec, onRerun, notify }: { rec: RecordDetail; onRerun: () => void; notify: Notify }) {
  const [mode, setMode] = useState<'fixture' | 'model'>('fixture');
  const [busy, setBusy] = useState(false);
  const runs = rec.runs ?? [];
  const rerun = async (ruleVersion: 'v1' | 'v2') => {
    setBusy(true);
    try {
      const r = await api<Run>(`/records/${rec.id}/rerun`, { method: 'POST', body: { mode, ruleVersion } });
      notify(r.error ? 'error' : 'success', r.error ? `Re-run fell back to manual: ${r.error}` : `Re-ran extraction with rules ${ruleVersion} (${r.simulated ? 'simulated' : r.model}). The reviewed record was not changed.`);
      onRerun();
    } catch (e) {
      notify('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const first = runs[0];
  return (
    <section aria-labelledby="runs-h" className="panel">
      <h2 id="runs-h">AI drafts and rule versions</h2>
      <p className="muted">Re-running never changes the reviewed record. Use it to compare rule versions on the same packet.</p>
      <div className="row">
        <label>
          Re-run mode
          <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
            <option value="fixture">Fixture (simulated)</option>
            <option value="model">Real model</option>
          </select>
        </label>
        <button type="button" className="secondary" disabled={busy} onClick={() => rerun('v1')}>Re-run with rules v1</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => rerun('v2')}>Re-run with rules v2</button>
      </div>
      <ol className="runs">
        {runs.map((r) => {
          const diff = first && r.id !== first.id ? changedPaths(first.draft, r.draft) : [];
          const a = flatten(first?.draft ?? r.draft);
          const b = flatten(r.draft);
          return (
            <li key={r.id}>
              <RunBadge run={r} /> <span className="muted">{new Date(r.createdAt).toLocaleString()}{r.id === rec.currentRunId ? ' · used for review' : ''}</span>
              {r.error && <p className="bad">Model error: {r.error}</p>}
              {diff.length > 0 && (
                <table className="diff">
                  <caption>Differences from the first draft</caption>
                  <thead><tr><th scope="col">Field</th><th scope="col">First draft</th><th scope="col">This run</th></tr></thead>
                  <tbody>
                    {diff.map((k) => (
                      <tr key={k}><td>{k}</td><td>{show(a.get(k))}</td><td>{show(b.get(k))}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {r.trace.length > 0 && (
                <details>
                  <summary>Model and tool trace ({r.trace.length} steps)</summary>
                  <pre>{JSON.stringify(r.trace, null, 2)}</pre>
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function VendorView({ rec }: { rec: RecordDetail }) {
  const c = rec.canonical;
  return (
    <article aria-labelledby="v-h">
      <header className="rec-head">
        <h1 id="v-h">{c.companyName.value ?? 'Your submission'}</h1>
        <StatusBadge status={rec.status} />
      </header>
      <p>{rec.status === 'approved' ? 'NewCo has approved this record.' : 'NewCo staff are reviewing this submission. Only staff can verify evidence and approve.'}</p>
      <dl className="summary">
        <dt>Contact</dt><dd>{show([c.contactName.value, c.contactEmail.value, c.contactPhone.value].filter(Boolean))}</dd>
        <dt>Category</dt><dd>{show(c.serviceCategory.value)}</dd>
        <dt>Service areas</dt><dd>{show(c.serviceAreas.value)}</dd>
        <dt>Availability</dt><dd>{show(c.availability.value)}</dd>
        <dt>Pricing</dt><dd><ul>{c.pricing.map((p, i) => <li key={i}>{p.service}: {formatPrice(p)}</li>)}</ul></dd>
      </dl>
      <h2>What you submitted</h2>
      <blockquote className="packet">{rec.sourceText}</blockquote>
    </article>
  );
}
