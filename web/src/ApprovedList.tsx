import { useEffect, useState } from 'react';
import { api, formatPrice, show, type PricingItem } from './api';
import type { Notify } from './App';

type Approved = {
  id: string;
  companyName: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  serviceCategory: string | null;
  serviceAreas: string[] | null;
  availability: string | null;
  pricing: PricingItem[];
  approvedBy: string;
  approvedAt: string;
};

export function ApprovedList({ notify }: { notify: Notify }) {
  const [rows, setRows] = useState<Approved[] | null>(null);
  useEffect(() => {
    api<Approved[]>('/approved-vendors').then(setRows).catch((e) => notify('error', e.message));
  }, [notify]);
  return (
    <section aria-labelledby="ap-h">
      <h1 id="ap-h">Approved vendors</h1>
      {rows === null ? (
        <p>Loading…</p>
      ) : rows.length === 0 ? (
        <p>No approved vendors yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Vendor</th>
              <th scope="col">Category</th>
              <th scope="col">Areas</th>
              <th scope="col">Pricing (as stated; units not comparable)</th>
              <th scope="col">Contact</th>
              <th scope="col">Approved</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><a href={`#/records/${r.id}`}>{r.companyName}</a></td>
                <td>{show(r.serviceCategory)}</td>
                <td>{show(r.serviceAreas)}</td>
                <td><ul>{r.pricing.map((p, i) => <li key={i}>{p.service}: {formatPrice(p)}</li>)}</ul></td>
                <td>{show([r.contactName, r.contactEmail, r.contactPhone].filter(Boolean))}</td>
                <td>{r.approvedBy}<br />{new Date(r.approvedAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
