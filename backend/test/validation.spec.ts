import { validateInvoice } from '../src/rules';
import { Invoice } from '../src/types';

const base = (): Invoice => ({
    invoice_number: 'INV-1', invoice_date: '2024-03-05', supplier_name: 'Acme', customer_name: 'Globex',
    subtotal: 100, tax: 10, total: 110, currency: 'USD',
    line_items: [
        { description: 'A', quantity: 2, unit_price: 25, amount: 50 },
        { description: 'B', quantity: 1, unit_price: 50, amount: 50 },
    ],
    confidence: 0.95, uncertain_fields: [],
});
const codes = (inv: Invoice) => validateInvoice(inv, 0).map((i) => i.code);

describe('validateInvoice', () => {
    it('accepts a consistent invoice', () => expect(codes(base())).toEqual([]));

    it('flags missing fields', () => {
        const inv = { ...base(), invoice_number: null, supplier_name: null };
        expect(codes(inv).filter((c) => c === 'MISSING_FIELD')).toHaveLength(2);
    });

    it('flags total mismatch', () => expect(codes({ ...base(), total: 150 })).toContain('TOTAL_MISMATCH'));

    it('flags subtotal vs line items mismatch', () => expect(codes({ ...base(), subtotal: 90, total: 100 })).toContain('SUBTOTAL_MISMATCH'));

    it('flags line item arithmetic', () => {
        const inv = base();
        inv.line_items[0].amount = 99;
        expect(codes(inv)).toContain('LINE_ITEM_MISMATCH');
    });

    it('flags negative values, invalid date and currency', () => {
        const c = codes({ ...base(), tax: -1, invoice_date: '2024-02-31', currency: '$' });
        expect(c).toEqual(expect.arrayContaining(['NEGATIVE_VALUE', 'INVALID_DATE', 'INVALID_CURRENCY']));
    });

    it('flags low confidence and uncertain fields for manual review', () => {
        const c = codes({ ...base(), confidence: 0.4, uncertain_fields: ['total'] });
        expect(c).toEqual(expect.arrayContaining(['LOW_CONFIDENCE', 'UNCERTAIN_FIELDS']));
    });

    it('tolerates tiny rounding differences', () => expect(codes({ ...base(), total: 110.01 })).toEqual([]));
});