import { reconcile } from '../src/reconcile';

const row = (id: string, type: string, o: any = {}) => ({
    id, originalName: `${id}.${type}`, type,
    inv: { invoice_number: 'INV-5001', supplier_name: 'Acme Ltd', invoice_date: '2024-03-05', currency: 'USD', subtotal: 100, tax: 10, total: 110, customer_name: 'Globex', ...o },
});

describe('reconcile', () => {
    it('reports a mismatch between a PDF and a spreadsheet', () => {
        const r = reconcile([row('a', 'pdf'), row('b', 'spreadsheet', { total: 120 })]);
        expect(r).toHaveLength(1);
        expect(r[0].status).toBe('mismatch');
        expect(r[0].mismatches.map((m: any) => m.field)).toEqual(['total']);
    });

    it('reports a match when values agree (case/space insensitive)', () => {
        const r = reconcile([row('a', 'pdf'), row('b', 'spreadsheet', { customer_name: ' GLOBEX ' })]);
        expect(r[0].status).toBe('match');
    });

    it('does not treat a missing value as a conflict', () => {
        const r = reconcile([row('a', 'pdf'), row('b', 'spreadsheet', { tax: null })]);
        expect(r[0].status).toBe('match');
    });

    it('ignores invoices that exist in only one document', () => {
        expect(reconcile([row('a', 'pdf')])).toEqual([]);
    });
});