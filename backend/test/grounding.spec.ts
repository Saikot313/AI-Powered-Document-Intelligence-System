import { checkGrounding } from '../src/grounding';
import { Invoice } from '../src/types';

const inv = (o: Partial<Invoice> = {}): Invoice => ({
    invoice_number: 'INV-1', invoice_date: '2024-03-05', supplier_name: 'Acme Ltd', customer_name: null,
    subtotal: 100, tax: 10, total: 110, currency: 'USD', line_items: [], confidence: 1, uncertain_fields: [], ...o,
});
const TEXT = 'Invoice No: INV-1\nSupplier: ACME LTD\nSubtotal 100.00\nTax 10.00\nTotal 1,110.00 and 110.00';

describe('checkGrounding', () => {
    it('accepts values present in the text', () => expect(checkGrounding([inv()], TEXT)).toEqual([]));

    it('flags an amount that is not in the text as an error', () => {
        const r = checkGrounding([inv({ total: 999 })], TEXT);
        expect(r).toHaveLength(1);
        expect(r[0]).toMatchObject({ code: 'NOT_IN_SOURCE', field: 'total', severity: 'error' });
    });

    it('flags a supplier that is not in the text as a warning', () => {
        const r = checkGrounding([inv({ supplier_name: 'Other Corp' })], TEXT);
        expect(r[0]).toMatchObject({ field: 'supplier_name', severity: 'warning' });
    });

    it('ignores null and zero values', () => {
        expect(checkGrounding([inv({ tax: 0, subtotal: null })], TEXT)).toEqual([]);
    });
});