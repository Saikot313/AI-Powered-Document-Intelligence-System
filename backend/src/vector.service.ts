import { QdrantClient } from '@qdrant/js-client-rest';
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { OcrClient } from './ocr-client.service';

const COL = 'documents';
const DIM = 384;
const MAX_CHUNKS = Number(process.env.MAX_EMBED_CHUNKS ?? 2000);

function chunk(text: string, size = 1000, overlap = 150): string[] {
    const out: string[] = [];
    for (let i = 0; i < text.length; i += size - overlap) out.push(text.slice(i, i + size));
    return out;
}

@Injectable()
export class VectorService {
    private client = new QdrantClient({
        url: process.env.QDRANT_URL ?? 'http://localhost:6333',
        checkCompatibility: false,
    });
    private ready?: Promise<void>;

    constructor(private ocr: OcrClient) { }

    private ensure() {
        return (this.ready ??= this.client
            .getCollections()
            .then(async (r) => {
                if (!r.collections.some((c) => c.name === COL)) {
                    await this.client.createCollection(COL, { vectors: { size: DIM, distance: 'Cosine' } });
                }
            })
            .catch((e) => {
                this.ready = undefined;
                throw e;
            }));
    }

    async index(docId: string, text: string) {
        await this.ensure();
        await this.client.delete(COL, { wait: true, filter: { must: [{ key: 'documentId', match: { value: docId } }] } });
        const chunks = chunk(text).slice(0, MAX_CHUNKS);
        for (let i = 0; i < chunks.length; i += 32) {
            const batch = chunks.slice(i, i + 32);
            const vectors = await this.ocr.embed(batch);
            await this.client.upsert(COL, {
                wait: true,
                points: batch.map((t, j) => ({ id: randomUUID(), vector: vectors[j], payload: { documentId: docId, chunk: i + j, text: t } })),
            });
        }
    }

    async search(q: string, limit = 30): Promise<{ documentId: string; score: number; snippet: string }[]> {
        await this.ensure();
        const [vector] = await this.ocr.embed([q]);
        const res = await this.client.query(COL, { query: vector, limit, with_payload: true });
        const hits = res.points;
        const best = new Map<string, { score: number; snippet: string }>();
        for (const h of hits) {
            const p: any = h.payload;
            if (!best.has(p.documentId)) best.set(p.documentId, { score: h.score, snippet: String(p.text).slice(0, 300) });
        }
        return [...best.entries()].map(([documentId, v]) => ({ documentId, ...v }));
    }
}