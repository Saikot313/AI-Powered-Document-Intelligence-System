export const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

async function req(path: string, init?: RequestInit) {
    const r = await fetch(API + path, { cache: 'no-store', ...init });
    if (!r.ok) throw new Error((await r.text()) || r.statusText);
    return r.json();
}

const json = (method: string, body?: any): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
});

export const api = {
    list: (p: Record<string, string> = {}) => req(`/documents?${new URLSearchParams(p)}`),
    get: (id: string) => req(`/documents/${id}`),
    upload: (files: File[]) => {
        const fd = new FormData();
        files.forEach((f) => fd.append('files', f));
        return req('/documents', { method: 'POST', body: fd });
    },
    correct: (id: string, invoices: any[], approve = false) => req(`/documents/${id}/corrections`, json('PATCH', { invoices, approve })),
    reprocess: (id: string) => req(`/documents/${id}/reprocess`, json('POST')),
    reprocessFailed: () => req('/documents/reprocess-failed', json('POST')),
    search: (q: string, mode: string) => req(`/search?${new URLSearchParams({ q, mode })}`),
    stats: () => req('/stats'),
};