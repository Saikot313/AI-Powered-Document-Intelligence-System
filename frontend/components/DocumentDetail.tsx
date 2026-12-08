'use client';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

const FIELDS: [string, string][] = [
    ['invoice_number', 'Invoice number'], ['invoice_date', 'Invoice date (YYYY-MM-DD)'],
    ['supplier_name', 'Supplier'], ['customer_name', 'Customer'],
    ['subtotal', 'Subtotal'], ['tax', 'Tax'], ['total', 'Total'], ['currency', 'Currency'],
];

export default function DocumentDetail({ id, onChanged }: { id: string; onChanged: () => void }) {
    const [doc, setDoc] = useState<any>(null);
    const [inv, setInv] = useState<any[]>([]);
    const [err, setErr] = useState('');
    const dirty = useRef(false);

    const load = async () => {
        try {
            const d = await api.get(id);
            setDoc(d);
            if (!dirty.current) setInv(JSON.parse(JSON.stringify(d.result?.invoices ?? [])));
        } catch (e: any) { setErr(e.message); }
    };

    useEffect(() => {
        dirty.current = false; setDoc(null); setErr('');
        load();
        const t = setInterval(() => { if (!dirty.current) load(); }, 3000);
        return () => clearInterval(t);
    }, [id]);

    const setField = (i: number, k: string, v: string) => {
        dirty.current = true;
        setInv((p) => p.map((x, j) => (j === i ? { ...x, [k]: v === '' ? null : v } : x)));
    };
    const setItem = (i: number, n: number, k: string, v: string) => {
        dirty.current = true;
        setInv((p) => p.map((x, j) => j !== i ? x : { ...x, line_items: x.line_items.map((li: any, m: number) => (m === n ? { ...li, [k]: v === '' ? null : v } : li)) }));
    };
    const addItem = (i: number) => {
        dirty.current = true;
        setInv((p) => p.map((x, j) => j !== i ? x : { ...x, line_items: [...x.line_items, { description: null, quantity: null, unit_price: null, amount: null }] }));
    };

    const save = async (approve = false) => {
        try {
            const d = await api.correct(id, inv, approve);
            dirty.current = false;
            setDoc((p: any) => ({ ...p, ...d }));
            setInv(d.result.invoices);
            setErr('');
            onChanged();
        } catch (e: any) { setErr(e.message); }
    };

    const reprocess = async () => {
        try { await api.reprocess(id); dirty.current = false; onChanged(); load(); } catch (e: any) { setErr(e.message); }
    };

    if (!doc) return <div className="card">{err || 'Loading...'}</div>;
    const issues: any[] = doc.validationErrors ?? [];
    const bad = (i: number, f: string) => issues.some((x) => x.invoiceIndex === i && x.field === f);

    return (
        <div>
            <div className="card">
                <div className="row">
                    <b>{doc.originalName}</b><span className={`badge ${doc.status}`}>{doc.status}</span>
                    <button onClick={reprocess} disabled={doc.status === 'processing' || doc.status === 'queued'}>Reprocess</button>
                </div>
                {doc.error && <div className="err">Error: {doc.error}</div>}
                {doc.metadata?.warnings?.length > 0 && <div className="warn">{doc.metadata.warnings.slice(0, 5).map((w: string) => <div key={w}>⚠ {w}</div>)}</div>}
                {err && <div className="err">{err}</div>}
                <small>{doc.metadata?.type} | pages/sheets: {doc.metadata?.page_count ?? '-'} | OCR pages: {doc.metadata?.ocr_pages ?? 0}</small>
            </div>

            {issues.length > 0 && (
                <div className="card">
                    <b>Validation issues ({issues.length})</b>
                    {issues.map((x, k) => (
                        <div key={k} className={x.severity === 'error' ? 'err' : 'warn'}>
                            {x.severity === 'error' ? '✖' : '⚠'} {x.invoiceIndex >= 0 ? `Invoice #${x.invoiceIndex + 1}: ` : ''}{x.message} <small>[{x.code}]</small>
                        </div>
                    ))}
                </div>
            )}

            {inv.map((x, i) => (
                <div className="card" key={i}>
                    <b>Invoice #{i + 1}</b> {x.confidence != null && <small>(model confidence {x.confidence})</small>}
                    <div className="fields" style={{ marginTop: 8 }}>
                        {FIELDS.map(([k, label]) => (
                            <div key={k}>
                                <label>{label}</label>
                                <input className={bad(i, k) ? 'bad' : ''} value={x[k] ?? ''} onChange={(e) => setField(i, k, e.target.value)} placeholder="(missing)" />
                            </div>
                        ))}
                    </div>
                    <h3>Line items</h3>
                    <table>
                        <thead><tr><th>Description</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead>
                        <tbody>
                            {x.line_items.map((li: any, n: number) => (
                                <tr key={n}>
                                    {['description', 'quantity', 'unit_price', 'amount'].map((k) => (
                                        <td key={k}>
                                            <input className={issues.some((z) => z.invoiceIndex === i && z.field === `line_items[${n}]`) ? 'bad' : ''}
                                                style={{ width: '100%' }} value={li[k] ?? ''} onChange={(e) => setItem(i, n, k, e.target.value)} />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <button onClick={() => addItem(i)} style={{ marginTop: 6 }}>+ line item</button>
                </div>
            ))}

            {doc.result && (
                <div className="row" style={{ marginBottom: 12 }}>
                    <button className="primary" onClick={() => save(false)}>Save corrections &amp; re-validate</button>
                    <button onClick={() => save(true)}>Approve as is</button>
                </div>
            )}

            <div className="card">
                <b>Processing history</b>
                {(doc.history ?? []).map((h: any, k: number) => (
                    <div key={k}><small>{new Date(h.at).toLocaleTimeString()} - {h.event} {h.detail ? JSON.stringify(h.detail) : ''}</small></div>
                ))}
            </div>

            {doc.textPreview && (
                <div className="card">
                    <b>Extracted text</b> <small>({doc.textLength} chars, first 5000 shown)</small>
                    <pre>{doc.textPreview}</pre>
                </div>
            )}
        </div>
    );
}