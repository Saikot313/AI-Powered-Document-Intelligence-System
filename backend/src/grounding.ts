import { toNumber } from './normalize';
import { Invoice, ValidationIssue } from './types';

const alnum = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const cents = (n: number) => Math.round(n * 100) / 100;

export function checkGrounding(invoices: Invoice[], text: string): ValidationIssue[] {
    const flat = alnum(text);
    const nums = new Set<number>();
    for (const m of text.match(/\d[\d.,]*/g) ?? []) {
        const n = toNumber(m);
        if (n !== null) nums.add(cents(n));
    }

    const out: ValidationIssue[] = [];
    invoices.forEach((inv, i) => {
        for (const f of ['invoice_number', 'supplier_name'] as const) {
            const v = inv[f];
            if (v && !flat.includes(alnum(v))) {
                out.push({
                    invoiceIndex: i, field: f, code: 'NOT_IN_SOURCE', severity: 'warning',
                    message: `${f} "${v}" was not found in the document text (possible OCR correction or invented value)`,
                });
            }
        }
        for (const f of ['subtotal', 'tax', 'total'] as const) {
            const v = inv[f];
            if (v !== null && v !== 0 && !nums.has(cents(v))) {
                out.push({
                    invoiceIndex: i, field: f, code: 'NOT_IN_SOURCE', severity: 'error',
                    message: `${f} ${v} does not appear in the document text (value may be invented or calculated)`,
                });
            }
        }
    });
    return out;
}