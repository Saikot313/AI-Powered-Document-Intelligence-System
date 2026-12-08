import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { validateInvoice } from './rules';
import { Invoice, ValidationIssue } from './types';

@Injectable()
export class ValidationService {
    constructor(@InjectDataSource() private ds: DataSource) { }

    async validateAll(invoices: Invoice[], docId: string): Promise<ValidationIssue[]> {
        if (!invoices.length) {
            return [{ invoiceIndex: -1, field: 'invoices', code: 'NO_INVOICE_FOUND', severity: 'error', message: 'No invoice was detected in this document' }];
        }
        const issues = invoices.flatMap((inv, i) => validateInvoice(inv, i));
        const seen = new Set<string>();

        for (let i = 0; i < invoices.length; i++) {
            const inv = invoices[i];
            if (!inv.invoice_number) continue;
            const num = inv.invoice_number.toLowerCase();
            const sup = (inv.supplier_name ?? '').toLowerCase();

            const key = `${num}|${sup}`;
            if (seen.has(key)) {
                issues.push({ invoiceIndex: i, field: 'invoice_number', code: 'DUPLICATE_IN_DOCUMENT', severity: 'error', message: `Invoice ${inv.invoice_number} appears more than once in this document` });
            }
            seen.add(key);

            const rows = await this.ds.query(
                `SELECT d.id FROM documents d,
           jsonb_array_elements(COALESCE(d.result->'invoices', '[]'::jsonb)) x
         WHERE d.id <> $1
           AND lower(x->>'invoice_number') = $2
           AND lower(coalesce(x->>'supplier_name','')) = $3
         LIMIT 1`,
                [docId, num, sup],
            );
            if (rows.length) {
                issues.push({ invoiceIndex: i, field: 'invoice_number', code: 'DUPLICATE_INVOICE', severity: 'error', message: `Same invoice number and supplier already exist in document ${rows[0].id}` });
            }
        }
        return issues;
    }
}