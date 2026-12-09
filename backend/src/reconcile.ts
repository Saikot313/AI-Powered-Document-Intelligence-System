export interface InvoiceRow {
    id: string;
    originalName: string;
    type: string | null;
    inv: any;
}

const FIELDS: [string, 'text' | 'num'][] = [
    ['invoice_date', 'text'],
    ['customer_name', 'text'],
    ['currency', 'text'],
    ['subtotal', 'num'],
    ['tax', 'num'],
    ['total', 'num'],
];

const keyOf = (kind: 'text' | 'num', v: any) =>
    kind === 'num' ? String(Math.round(Number(v) * 100) / 100) : String(v).trim().toLowerCase().replace(/\s+/g, ' ');


export function reconcile(rows: InvoiceRow[]) {
    const groups = new Map<string, InvoiceRow[]>();
    for (const r of rows) {
        const num = r.inv?.invoice_number;
        if (!num) continue;
        const key = `${String(num).toLowerCase()}|${String(r.inv.supplier_name ?? '').toLowerCase()}`;
        const g = groups.get(key);
        if (g) g.push(r);
        else groups.set(key, [r]);
    }

    const out: any[] = [];
    for (const g of groups.values()) {
        const docIds = new Set(g.map((r) => r.id));
        if (docIds.size < 2) continue;

        const mismatches: any[] = [];
        for (const [f, kind] of FIELDS) {
            const values = g
                .filter((r) => r.inv[f] !== null && r.inv[f] !== undefined && r.inv[f] !== '')
                .map((r) => ({ documentId: r.id, originalName: r.originalName, source: r.type, value: r.inv[f] }));
            if (new Set(values.map((v) => keyOf(kind, v.value))).size > 1) mismatches.push({ field: f, values });
        }

        const seen = new Set<string>();
        const documents = g
            .filter((r) => !seen.has(r.id) && !!seen.add(r.id))
            .map((r) => ({ id: r.id, originalName: r.originalName, source: r.type }));

        out.push({
            invoice_number: g[0].inv.invoice_number,
            supplier_name: g[0].inv.supplier_name ?? null,
            documents,
            status: mismatches.length ? 'mismatch' : 'match',
            mismatches,
        });
    }
    return out.sort((a, b) => (a.status === b.status ? 0 : a.status === 'mismatch' ? -1 : 1));
}