import { normalizeInvoice, toNumber } from '../src/normalize';

describe('toNumber', () => {
    it('parses formats', () => {
        expect(toNumber('$1,234.50')).toBe(1234.5);
        expect(toNumber('1.234,50')).toBe(1234.5);
        expect(toNumber('12,5')).toBe(12.5);
        expect(toNumber('(12.00)')).toBe(-12);
        expect(toNumber(7)).toBe(7);
    });
    it('returns null instead of inventing', () => {
        expect(toNumber('abc')).toBeNull();
        expect(toNumber('')).toBeNull();
        expect(toNumber(undefined)).toBeNull();
    });
});

describe('normalizeInvoice', () => {
    it('handles missing values and string "null"', () => {
        const inv = normalizeInvoice({ invoice_number: 'null', total: '1,000.00', currency: 'usd', line_items: [{ amount: '5' }] });
        expect(inv.invoice_number).toBeNull();
        expect(inv.total).toBe(1000);
        expect(inv.currency).toBe('USD');
        expect(inv.line_items[0]).toEqual({ description: null, quantity: null, unit_price: null, amount: 5 });
        expect(inv.supplier_name).toBeNull();
    });
    it('survives garbage input', () => {
        expect(normalizeInvoice(null).line_items).toEqual([]);
    });
});