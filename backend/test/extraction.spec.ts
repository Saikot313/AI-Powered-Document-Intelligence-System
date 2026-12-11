import 'reflect-metadata';
import axios from 'axios';

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

const post = (axios as any).post as jest.Mock;

const VALID = JSON.stringify({
    invoices: [{ invoice_number: 'INV-1', total: 110, line_items: [], confidence: 1, uncertain_fields: [] }],
});
const reply = (text: string) => ({ data: { candidates: [{ content: { parts: [{ text }] } }] } });
const bigPage = (n: number) => ({ page: n, text: 'Item 1.00 '.repeat(1100), method: 'text', confidence: null });

let ExtractionService: any;
beforeAll(() => {
    process.env.MAX_LLM_CHUNKS = '2';
    ExtractionService = require('../src/extraction.service').ExtractionService;
});
beforeEach(() => post.mockReset());

describe('truncation', () => {
    it('reports truncation when a document has more chunks than MAX_LLM_CHUNKS', async () => {
        post.mockResolvedValue(reply(VALID));
        const r = await new ExtractionService().extract([bigPage(1), bigPage(2), bigPage(3)]);
        expect(r.truncated).toEqual({ analysed: 2, total: 3 });
        expect(post).toHaveBeenCalledTimes(2);
    });

    it('reports no truncation for a small document', async () => {
        post.mockResolvedValue(reply(VALID));
        const r = await new ExtractionService().extract([{ page: 1, text: 'Invoice INV-1 total 110.00', method: 'text', confidence: null }]);
        expect(r.truncated).toBeNull();
        expect(r.invoices).toHaveLength(1);
    });
});

describe('JSON retry', () => {
    const page = [{ page: 1, text: 'Invoice INV-1 total 110.00', method: 'text', confidence: null }];

    it('retries once when the first answer is not valid JSON', async () => {
        post.mockResolvedValueOnce(reply('sorry, here is the invoice: ???')).mockResolvedValueOnce(reply(VALID));
        const r = await new ExtractionService().extract(page);
        expect(post).toHaveBeenCalledTimes(2);
        expect(r.invoices[0].invoice_number).toBe('INV-1');
    });

    it('retries when the JSON has the wrong shape', async () => {
        post.mockResolvedValueOnce(reply('{"foo": 1}')).mockResolvedValueOnce(reply(VALID));
        const r = await new ExtractionService().extract(page);
        expect(post).toHaveBeenCalledTimes(2);
        expect(r.invoices).toHaveLength(1);
    });

    it('retries when the answer is empty', async () => {
        post.mockResolvedValueOnce({ data: { candidates: [] } }).mockResolvedValueOnce(reply(VALID));
        const r = await new ExtractionService().extract(page);
        expect(post).toHaveBeenCalledTimes(2);
        expect(r.invoices).toHaveLength(1);
    });

    it('fails after the second bad answer instead of looping', async () => {
        post.mockResolvedValue(reply('not json at all'));
        await expect(new ExtractionService().extract(page)).rejects.toThrow(/invalid JSON/);
        expect(post).toHaveBeenCalledTimes(2);
    });
});