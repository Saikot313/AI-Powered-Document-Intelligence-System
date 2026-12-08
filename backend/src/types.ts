export interface LineItem {
    description: string | null;
    quantity: number | null;
    unit_price: number | null;
    amount: number | null;
}

export interface Invoice {
    invoice_number: string | null;
    invoice_date: string | null;
    supplier_name: string | null;
    customer_name: string | null;
    subtotal: number | null;
    tax: number | null;
    total: number | null;
    currency: string | null;
    line_items: LineItem[];
    confidence: number | null;
    uncertain_fields: string[];
}

export interface ValidationIssue {
    invoiceIndex: number;
    field: string;
    code: string;
    severity: 'error' | 'warning';
    message: string;
}

export interface Page {
    page: number;
    text: string;
    method: string;
    confidence: number | null;
}

export interface HistoryEvent {
    at: string;
    event: string;
    detail?: any;
}

export type DocStatus = 'queued' | 'processing' | 'completed' | 'needs_review' | 'failed';