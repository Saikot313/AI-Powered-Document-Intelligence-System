import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { normalizeInvoice } from './normalize';
import { Invoice, Page } from './types';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';
const CHUNK_CHARS = 12000;
const MAX_CHUNKS = Number(process.env.MAX_LLM_CHUNKS ?? 60);
const CONCURRENCY = Number(process.env.LLM_CONCURRENCY ?? 1);

const SYSTEM = `You extract invoice data from raw document text. The text may come from OCR and contain noise, or from spreadsheets (cells separated by " | ").
Return ONLY a JSON object, no markdown, in this exact shape:
{"invoices":[{"invoice_number":string|null,"invoice_date":"YYYY-MM-DD"|null,"supplier_name":string|null,"customer_name":string|null,"subtotal":number|null,"tax":number|null,"total":number|null,"currency":string|null,"line_items":[{"description":string|null,"quantity":number|null,"unit_price":number|null,"amount":number|null}],"confidence":number,"uncertain_fields":[string]}]}
Rules:
- NEVER invent, guess or calculate values that are not in the text. If a value is missing or you are not sure, use null.
- Put the names of fields you are unsure about (blurry OCR, ambiguous) in "uncertain_fields" and lower "confidence" (0 to 1).
- Numbers must be plain numbers: no currency symbols, no thousand separators.
- Dates must be ISO YYYY-MM-DD; if the date is ambiguous or cannot be converted with certainty, use null and add it to uncertain_fields.
- currency must be a 3-letter ISO 4217 code only if clearly stated (e.g. "$" alone is ambiguous -> null unless the document makes it clear).
- Return one object per distinct invoice. If the text contains no invoice, return {"invoices":[]}.`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ExtractResult {
    invoices: Invoice[];
    truncated: { analysed: number; total: number } | null;
}

@Injectable()
export class ExtractionService {
    async extract(pages: Page[]): Promise<ExtractResult> {
        const all = this.chunk(pages);
        const chunks = all.slice(0, MAX_CHUNKS);
        const out: Invoice[] = [];
        for (let i = 0; i < chunks.length; i += CONCURRENCY) {
            const res = await Promise.all(chunks.slice(i, i + CONCURRENCY).map((c) => this.callLlm(c)));
            res.forEach((r) => out.push(...r));
        }
        return {
            invoices: out,
            truncated: all.length > MAX_CHUNKS ? { analysed: MAX_CHUNKS, total: all.length } : null,
        };
    }

    private chunk(pages: Page[]): string[] {
        const chunks: string[] = [];
        let cur = '';
        for (const p of pages) {
            const t = `[page ${p.page}]\n${p.text}\n`;
            for (let o = 0; o < t.length; o += CHUNK_CHARS) {
                const piece = t.slice(o, o + CHUNK_CHARS);
                if (cur.length + piece.length > CHUNK_CHARS && cur) {
                    chunks.push(cur);
                    cur = '';
                }
                cur += piece;
            }
        }
        if (cur) chunks.push(cur);
        return chunks.filter((c) => c.replace(/\[page \d+\]/g, '').replace(/\s/g, '').length >= 20);
    }

    private async post(text: string) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
        for (let attempt = 0; ; attempt++) {
            try {
                const r = await axios.post(
                    url,
                    {
                        systemInstruction: { parts: [{ text: SYSTEM }] },
                        contents: [{ role: 'user', parts: [{ text: `Document text:\n\n${text}` }] }],
                        generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 8000 },
                    },
                    { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' }, timeout: 120000 },
                );
                return r.data;
            } catch (e: any) {
                const status = e.response?.status;
                if ((status === 429 || status === 503) && attempt < 4) {
                    await sleep(10000 * (attempt + 1)); // free tier rate limit: wait and retry
                    continue;
                }
                const detail = e.response?.data?.error?.message ?? e.message;
                throw new Error(`Gemini API error ${status ?? ''}: ${detail}`);
            }
        }
    }

    private async callLlm(text: string): Promise<Invoice[]> {
        let lastError = 'LLM returned invalid JSON';
        for (let attempt = 0; attempt < 2; attempt++) {
            const data = await this.post(text);
            const raw = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('');
            if (!raw) {
                lastError = 'Gemini returned an empty response (possibly blocked)';
                continue;
            }
            let parsed: any;
            try {
                parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
            } catch {
                lastError = 'LLM returned invalid JSON';
                continue;
            }
            if (!Array.isArray(parsed?.invoices)) {
                lastError = 'LLM JSON has no "invoices" array';
                continue;
            }
            return parsed.invoices.map(normalizeInvoice);
        }
        throw new Error(lastError);
    }
}