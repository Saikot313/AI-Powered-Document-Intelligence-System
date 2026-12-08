import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { UnrecoverableError } from 'bullmq';
import { Page } from './types';

export interface OcrResult {
    pages: Page[];
    warnings: string[];
    meta: any;
}

@Injectable()
export class OcrClient {
    private base = process.env.OCR_URL ?? 'http://localhost:8000';

    async extract(path: string): Promise<OcrResult> {
        try {
            const r = await axios.post(`${this.base}/extract`, { path }, { timeout: 0, maxBodyLength: Infinity });
            return r.data;
        } catch (e: any) {
            const detail = e.response?.data?.detail ?? e.message;
            if (e.response?.status === 422) throw new UnrecoverableError(`File could not be processed: ${detail}`);
            throw new Error(`OCR service error: ${detail}`);
        }
    }

    async embed(texts: string[]): Promise<number[][]> {
        const r = await axios.post(`${this.base}/embed`, { texts }, { timeout: 10 * 60 * 1000 });
        return r.data.vectors;
    }
}