import { useEffect, useId, useState, type FormEvent } from 'react';
import { api, type Me, type RecordDetail } from './api';
import { navigate, type Notify } from './App';

type Sample = { packet_id: string; vendor_id: string; source_type: string; text: string };

const VENDORS = [
  { id: 'vendor-001', name: 'Tide HVAC Demo LLC' },
  { id: 'vendor-002', name: 'Marsh Garden Demo' },
  { id: 'vendor-003', name: 'Island Clean Demo' },
];

export function Intake({ me, notify }: { me: Me; notify: Notify }) {
  const [samples, setSamples] = useState<Sample[]>([]);
  const [vendorId, setVendorId] = useState(me.vendorId ?? 'vendor-001');
  const [packetId, setPacketId] = useState('');
  const [sourceType, setSourceType] = useState('vendor intake email');
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'auto' | 'fixture' | 'model' | 'manual'>('auto');
  const [ruleVersion, setRuleVersion] = useState<'' | 'v1' | 'v2'>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errId = useId();

  useEffect(() => {
    api<Sample[]>('/sample-packets').then(setSamples).catch(() => undefined);
  }, []);

  const load = (s: Sample) => {
    setText(s.text);
    setPacketId(s.packet_id);
    setSourceType(s.source_type);
    setVendorId(s.vendor_id);
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 20) {
      setError('Paste the full vendor packet (at least 20 characters).');
      return;
    }
    setError(null);
    setBusy(true);
    notify('info', mode === 'manual' ? 'Creating a manual draft…' : 'Preparing the AI draft… this can take a few seconds with a real model.');
    try {
      const body = { sourceText: text, packetId: packetId || null, sourceType, ...(me.role === 'staff' ? { vendorId, mode, ...(ruleVersion ? { ruleVersion } : {}) } : {}) };
      const rec = await api<RecordDetail>('/records', { method: 'POST', body });
      const flag = rec.canonical.flags.find((f) => f.code === 'model_failed');
      notify(flag ? 'error' : 'success', flag ? `Saved, but the AI draft failed. Review manually. ${flag.message}` : 'Packet submitted. Status: in review by NewCo staff.');
      navigate(`/records/${rec.id}`);
    } catch (err) {
      setError((err as Error).message);
      notify('error', `Submission failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="intake-h">
      <h1 id="intake-h">Submit a vendor packet</h1>
      <p className="muted">
        Paste the vendor's information exactly as received. The original text is kept as evidence; AI prepares a draft only and NewCo staff confirm and approve.
      </p>
      {samples.length > 0 && (
        <p>
          Synthetic samples:{' '}
          {samples.map((s) => (
            <button key={s.packet_id} type="button" className="secondary" onClick={() => load(s)}>
              Load {s.packet_id}
            </button>
          ))}
        </p>
      )}
      <form onSubmit={submit} noValidate className="stack">
        {me.role === 'staff' && (
          <div className="row">
            <label>
              Vendor
              <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                {VENDORS.map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </label>
            <label>
              Draft mode
              <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="auto">Configured default</option>
                <option value="fixture">Fixture (simulated)</option>
                <option value="model">Real model</option>
                <option value="manual">Manual entry (no AI)</option>
              </select>
            </label>
            <label>
              Extraction rules
              <select value={ruleVersion} onChange={(e) => setRuleVersion(e.target.value as typeof ruleVersion)}>
                <option value="">Active version</option>
                <option value="v1">v1 (before the correction)</option>
                <option value="v2">v2 (after the correction)</option>
              </select>
            </label>
          </div>
        )}
        <div className="row">
          <label>
            Packet ID (optional)
            <input value={packetId} onChange={(e) => setPacketId(e.target.value)} maxLength={40} />
          </label>
          <label>
            Source type
            <input value={sourceType} onChange={(e) => setSourceType(e.target.value)} maxLength={80} />
          </label>
        </div>
        <label>
          Vendor packet <span aria-hidden="true">*</span>
          <textarea
            rows={10}
            value={text}
            onChange={(e) => setText(e.target.value)}
            required
            aria-invalid={!!error}
            aria-describedby={error ? errId : undefined}
          />
        </label>
        {error && (
          <p id={errId} className="field-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit for review'}</button>
        </div>
      </form>
    </section>
  );
}
