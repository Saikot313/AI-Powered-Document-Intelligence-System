import { Invoice } from './types';

export function toStr(v: any): string | null {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s === '' || s.toLowerCase() === 'null' ? null : s;
}

export function toNumber(v: any): number | null {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    let s = String(v).trim().replace(/[^\d.,\-()]/g, '');
    if (!s) return null;
    const neg = /^\(.*\)$/.test(s);
    s = s.replace(/[()]/g, '');
    const lastC = s.lastIndexOf(',');
    const lastD = s.lastIndexOf('.');
    if (lastC > -1 && lastD > -1) {
        s = lastC > lastD ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (lastC > -1) {
        s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
    }
    const n = parseFloat(s);
    if (!Number.isFinite(n)) return null;
    return neg ? -n : n;
}

export function normalizeInvoice(raw: any): Invoice {
    const items = Array.isArray(raw?.line_items) ? raw.line_items : [];
    const cur = toStr(raw?.currency);
    return {
        invoice_number: toStr(raw?.invoice_number),
        invoice_date: toStr(raw?.invoice_date),
        supplier_name: toStr(raw?.supplier_name),
        customer_name: toStr(raw?.customer_name),
        subtotal: toNumber(raw?.subtotal),
        tax: toNumber(raw?.tax),
        total: toNumber(raw?.total),
        currency: cur ? cur.toUpperCase() : null,
        line_items: items.map((i: any) => ({
            description: toStr(i?.description),
            quantity: toNumber(i?.quantity),
            unit_price: toNumber(i?.unit_price),
            amount: toNumber(i?.amount),
        })),
        confidence: toNumber(raw?.confidence),
        uncertain_fields: Array.isArray(raw?.uncertain_fields) ? raw.uncertain_fields.map(String) : [],
    };
}