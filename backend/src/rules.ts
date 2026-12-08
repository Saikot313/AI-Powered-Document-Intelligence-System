import { Invoice, ValidationIssue } from './types';

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.005);

export function validateInvoice(inv: Invoice, i: number, today = new Date()): ValidationIssue[] {
    const out: ValidationIssue[] = [];
    const add = (field: string, code: string, message: string, severity: 'error' | 'warning' = 'error') =>
        out.push({ invoiceIndex: i, field, code, severity, message });

    const required = ['invoice_number', 'invoice_date', 'supplier_name', 'customer_name', 'total', 'currency'];
    for (const f of required) {
        if ((inv as any)[f] === null || (inv as any)[f] === undefined) add(f, 'MISSING_FIELD', `${f} is missing`);
    }
    for (const f of ['subtotal', 'tax']) {
        if ((inv as any)[f] === null) add(f, 'MISSING_FIELD', `${f} is missing`, 'warning');
    }

    for (const f of ['subtotal', 'tax', 'total']) {
        const v = (inv as any)[f];
        if (v !== null && v < 0) add(f, 'NEGATIVE_VALUE', `${f} is negative (${v})`);
    }

    if (inv.invoice_date) {
        const d = new Date(inv.invoice_date + 'T00:00:00Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(inv.invoice_date) || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== inv.invoice_date) {
            add('invoice_date', 'INVALID_DATE', `invoice_date "${inv.invoice_date}" is not a valid YYYY-MM-DD date`);
        } else if (d.getTime() > today.getTime() + 86400000) {
            add('invoice_date', 'FUTURE_DATE', 'invoice_date is in the future', 'warning');
        }
    }
    if (inv.currency && !/^[A-Z]{3}$/.test(inv.currency)) {
        add('currency', 'INVALID_CURRENCY', `currency "${inv.currency}" is not a 3-letter ISO code`);
    }

    inv.line_items.forEach((li, k) => {
        if (li.quantity !== null && li.unit_price !== null && li.amount !== null && !close(li.quantity * li.unit_price, li.amount)) {
            add(`line_items[${k}]`, 'LINE_ITEM_MISMATCH',
                `quantity (${li.quantity}) x unit_price (${li.unit_price}) = ${(li.quantity * li.unit_price).toFixed(2)}, but amount is ${li.amount}`);
        }
    });
    if (inv.line_items.length === 0) add('line_items', 'NO_LINE_ITEMS', 'No line items found', 'warning');

    if (inv.line_items.length && inv.line_items.every((l) => l.amount !== null) && inv.subtotal !== null) {
        const sum = inv.line_items.reduce((s, l) => s + (l.amount as number), 0);
        if (!close(sum, inv.subtotal)) {
            add('subtotal', 'SUBTOTAL_MISMATCH', `Sum of line items (${sum.toFixed(2)}) does not match subtotal (${inv.subtotal})`);
        }
    }
    if (inv.subtotal !== null && inv.tax !== null && inv.total !== null) {
        if (!close(inv.subtotal + inv.tax, inv.total)) {
            add('total', 'TOTAL_MISMATCH', `subtotal (${inv.subtotal}) + tax (${inv.tax}) = ${(inv.subtotal + inv.tax).toFixed(2)}, but total is ${inv.total}`);
        }
        if (inv.tax > inv.subtotal && inv.subtotal > 0) add('tax', 'TAX_TOO_HIGH', 'tax is greater than subtotal');
    }

    if (inv.confidence !== null && inv.confidence < 0.7) {
        add('confidence', 'LOW_CONFIDENCE', `Model confidence is low (${inv.confidence})`);
    }
    if (inv.uncertain_fields.length) {
        add('uncertain_fields', 'UNCERTAIN_FIELDS', `Model was unsure about: ${inv.uncertain_fields.join(', ')}`);
    }
    return out;
}