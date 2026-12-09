const API = process.env.API_URL ?? 'http://localhost:4000/api';

async function upload(name: string, content: string | Buffer) {
    const fd = new FormData();
    fd.append('files', new Blob([new Uint8Array(Buffer.from(content))]), name);
    const r = await fetch(`${API}/documents`, { method: 'POST', body: fd });
    return (await r.json())[0];
}

async function waitDone(id: string) {
    const end = Date.now() + 170000;
    while (Date.now() < end) {
        const s = await (await fetch(`${API}/documents/${id}/status`)).json();
        if (!['queued', 'processing'].includes(s.status)) return s;
        await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error('timeout waiting for processing');
}

describe('API', () => {
    it('rejects unsupported file types', async () => {
        const d = await upload('a.txt', 'hello');
        expect(d.status).toBe('failed');
        expect(d.error).toMatch(/Unsupported/);
    });

    it('fails a corrupted PDF with a clear error', async () => {
        const d = await upload('bad.pdf', 'not a pdf');
        const s = await waitDone(d.id);
        expect(s.status).toBe('failed');
        expect(s.error).toMatch(/could not be processed/i);
    });

    it('returns 404 for unknown document and 400 for bad id', async () => {
        expect((await fetch(`${API}/documents/00000000-0000-4000-8000-000000000000`)).status).toBe(404);
        expect((await fetch(`${API}/documents/not-a-uuid`)).status).toBe(400);
    });

    it('returns 400 when search query is missing', async () => {
        expect((await fetch(`${API}/search`)).status).toBe(400);
    });

    it('requeues failed jobs', async () => {
        const r = await (await fetch(`${API}/documents/reprocess-failed`, { method: 'POST' })).json();
        expect(typeof r.requeued).toBe('number');
    });

    describe('CSV invoice (needs GEMINI_API_KEY)', () => {
        let id: string;
        const num = `INV-${Date.now()}`;
        const csv = `Invoice Number,${num}\nInvoice Date,2024-03-05\nSupplier,Acme Ltd\nCustomer,Globex Inc\nCurrency,USD\nDescription,Qty,Unit Price,Amount\nWidget,2,25.00,50.00\nGadget,1,50.00,50.00\nSubtotal,,,100.00\nTax,,,10.00\nTotal,,,110.00\n`;

        it('processes and extracts structured data', async () => {
            const d = await upload('invoice.csv', csv);
            id = d.id;
            const s = await waitDone(id);
            expect(['completed', 'needs_review']).toContain(s.status);
            const doc = await (await fetch(`${API}/documents/${id}`)).json();
            expect(doc.result.invoices.length).toBeGreaterThanOrEqual(1);
            expect(doc.result.invoices[0].total).toBe(110);
        });

        it('keyword search finds it', async () => {
            const r = await (await fetch(`${API}/search?q=${num}&mode=keyword`)).json();
            expect(r.some((x: any) => x.id === id)).toBe(true);
        });

        it('manual correction re-validates', async () => {
            const bad = { invoice_number: null, invoice_date: '2024-03-05', supplier_name: 'Acme', customer_name: 'G', subtotal: 100, tax: 10, total: 110, currency: 'USD', line_items: [] };
            const r = await fetch(`${API}/documents/${id}/corrections`, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invoices: [bad] }),
            });
            const doc = await r.json();
            expect(doc.status).toBe('needs_review');
            expect(doc.validationErrors.some((e: any) => e.code === 'MISSING_FIELD')).toBe(true);
        });
    });
});