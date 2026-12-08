'use client';
import { useEffect, useRef, useState } from 'react';
import DocumentDetail from '../components/DocumentDetail';
import { api } from '../lib/api';

const PROGRESS: Record<string, number> = { queued: 10, processing: 55, completed: 100, needs_review: 100, failed: 100 };

export default function Home() {
    const [docs, setDocs] = useState<any[]>([]);
    const [stats, setStats] = useState<any>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [status, setStatus] = useState('');
    const [q, setQ] = useState('');
    const [mode, setMode] = useState('keyword');
    const [results, setResults] = useState<any[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState('');
    const fileRef = useRef<HTMLInputElement>(null);

    async function refresh() {
        try {
            const r = await api.list(status ? { status } : {});
            setDocs(r.items);
            setStats(await api.stats());
        } catch (e: any) { setMsg(e.message); }
    }

    useEffect(() => {
        refresh();
        const t = setInterval(refresh, 3000);
        return () => clearInterval(t);
    }, [status]);

    async function upload() {
        const files = Array.from(fileRef.current?.files ?? []);
        if (!files.length) return;
        setBusy(true); setMsg('');
        try {
            await api.upload(files);
            if (fileRef.current) fileRef.current.value = '';
            await refresh();
        } catch (e: any) { setMsg(e.message); }
        setBusy(false);
    }

    async function search() {
        if (!q.trim()) { setResults(null); return; }
        try { setResults(await api.search(q, mode)); } catch (e: any) { setMsg(e.message); }
    }

    const list = results ?? docs;
    const done = stats ? stats.total - stats.queued - stats.processing : 0;

    return (
        <div className="wrap">
            <h1>AI Document Intelligence</h1>
            {msg && <div className="card err">{msg}</div>}
            <div className="grid">
                <div>
                    <div className="card">
                        <div className="row">
                            <input ref={fileRef} type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.xlsx,.xls,.csv" />
                            <button className="primary" onClick={upload} disabled={busy}>{busy ? 'Uploading...' : 'Upload'}</button>
                            <button onClick={async () => { await api.reprocessFailed(); refresh(); }}>Reprocess all failed</button>
                        </div>
                        {stats && (
                            <div style={{ marginTop: 10 }}>
                                <progress value={done} max={Math.max(stats.total, 1)} />
                                <small>
                                    {done}/{stats.total} finished | completed {stats.completed} | needs review {stats.needs_review} | failed {stats.failed}
                                    {stats.avgProcessingMs != null && ` | avg ${(stats.avgProcessingMs / 1000).toFixed(1)}s`}
                                </small>
                            </div>
                        )}
                    </div>

                    <div className="card">
                        <div className="row">
                            <input placeholder="Search documents..." value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} style={{ flex: 1 }} />
                            <select value={mode} onChange={(e) => setMode(e.target.value)}>
                                <option value="keyword">Keyword</option>
                                <option value="semantic">Semantic</option>
                            </select>
                            <button onClick={search}>Search</button>
                            {results && <button onClick={() => { setResults(null); setQ(''); }}>Clear</button>}
                        </div>
                        {!results && (
                            <div className="row" style={{ marginTop: 8 }}>
                                <span>Filter:</span>
                                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                                    <option value="">All</option>
                                    {['queued', 'processing', 'completed', 'needs_review', 'failed'].map((s) => <option key={s}>{s}</option>)}
                                </select>
                            </div>
                        )}
                    </div>

                    <div className="card">
                        <table>
                            <thead><tr><th>File</th><th>Status</th><th>Invoices</th><th>Issues</th><th>Time</th></tr></thead>
                            <tbody>
                                {list.map((d) => (
                                    <tr key={d.id} className={`clk ${selected === d.id ? 'sel' : ''}`} onClick={() => setSelected(d.id)}>
                                        <td>
                                            {d.originalName}
                                            {d.snippet && <div><small>{d.snippet.slice(0, 120)}... ({d.score?.toFixed(2)})</small></div>}
                                        </td>
                                        <td>
                                            <span className={`badge ${d.status}`}>{d.status}</span>
                                            <progress value={PROGRESS[d.status] ?? 0} max={100} />
                                        </td>
                                        <td>{d.result?.invoices?.length ?? '-'}</td>
                                        <td className={d.validationErrors?.length ? 'err' : ''}>{d.validationErrors?.length ?? 0}</td>
                                        <td>{d.processingMs ? `${(d.processingMs / 1000).toFixed(1)}s` : '-'}</td>
                                    </tr>
                                ))}
                                {!list.length && <tr><td colSpan={5}>No documents</td></tr>}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div>
                    {selected ? <DocumentDetail id={selected} onChanged={refresh} /> : <div className="card">Select a document to inspect it.</div>}
                </div>
            </div>
        </div>
    );
}