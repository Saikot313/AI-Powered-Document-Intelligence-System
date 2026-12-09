import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { extname } from 'path';
import { In, Repository, SelectQueryBuilder } from 'typeorm';
import { ALLOWED_EXT } from './config';
import { DocumentEntity } from './document.entity';
import { normalizeInvoice } from './normalize';
import { ValidationService } from './validation.service';
import { VectorService } from './vector.service';
import { reconcile } from './reconcile';

@Injectable()
export class DocumentsService implements OnModuleInit {
    constructor(
        @InjectRepository(DocumentEntity) private repo: Repository<DocumentEntity>,
        @InjectQueue('documents') private queue: Queue,
        private validation: ValidationService,
        private vectors: VectorService,
    ) { }

    async onModuleInit() {
        await this.repo.query(
            `CREATE INDEX IF NOT EXISTS idx_documents_fts ON documents USING GIN (to_tsvector('simple', coalesce("extractedText",'')))`,
        );
    }

    enqueue(id: string) {
        return this.queue.add('process', { id }, { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true, removeOnFail: true });
    }

    async create(files: Express.Multer.File[]) {
        const out = [];
        for (const f of files) {
            const ext = extname(f.originalname).toLowerCase();
            const ok = ALLOWED_EXT.includes(ext);
            const doc = await this.repo.save(
                this.repo.create({
                    originalName: f.originalname,
                    storedPath: f.path,
                    mimeType: f.mimetype,
                    size: f.size,
                    status: ok ? 'queued' : 'failed',
                    error: ok ? null : `Unsupported file type: ${ext || 'unknown'}`,
                    history: [{ at: new Date().toISOString(), event: ok ? 'uploaded' : 'rejected_unsupported_type' }],
                }),
            );
            if (ok) await this.enqueue(doc.id);
            out.push({ id: doc.id, originalName: doc.originalName, status: doc.status, error: doc.error });
        }
        return out;
    }

    private applyKeyword(qb: SelectQueryBuilder<DocumentEntity>, q: string) {
        qb.andWhere(
            `(to_tsvector('simple', coalesce(d."extractedText",'')) @@ plainto_tsquery('simple', :q)
        OR d."originalName" ILIKE :like OR d.result::text ILIKE :like)`,
            { q, like: `%${q}%` },
        );
    }

    async list(p: { status?: string; q?: string; page?: string; limit?: string }) {
        const page = Math.max(1, Number(p.page) || 1);
        const limit = Math.min(200, Number(p.limit) || 50);
        const qb = this.repo.createQueryBuilder('d').orderBy('d.createdAt', 'DESC').skip((page - 1) * limit).take(limit);
        if (p.status) qb.andWhere('d.status = :s', { s: p.status });
        if (p.q?.trim()) this.applyKeyword(qb, p.q.trim());
        const [items, total] = await qb.getManyAndCount();
        return { items, total, page, limit };
    }

    async getOrFail(id: string) {
        const doc = await this.repo.findOneBy({ id });
        if (!doc) throw new NotFoundException('Document not found');
        return doc;
    }

    async detail(id: string) {
        const doc = await this.getOrFail(id);
        const [t] = await this.repo.query(
            `SELECT left("extractedText", 5000) AS preview, length("extractedText") AS len FROM documents WHERE id = $1`,
            [id],
        );
        return { ...doc, textPreview: t?.preview ?? null, textLength: t?.len ?? 0 };
    }

    async status(id: string) {
        const d = await this.getOrFail(id);
        return { id: d.id, status: d.status, error: d.error, processingMs: d.processingMs, history: d.history };
    }

    async correct(id: string, body: { invoices?: any[]; approve?: boolean }) {
        if (!Array.isArray(body?.invoices)) throw new BadRequestException('invoices array is required');
        const doc = await this.getOrFail(id);
        // a human reviewed these values -> clear model uncertainty flags
        const invoices = body.invoices.map((x) => ({ ...normalizeInvoice(x), confidence: 1, uncertain_fields: [] }));
        const issues = await this.validation.validateAll(invoices, id);
        doc.result = { invoices };
        doc.validationErrors = issues;
        doc.status = body.approve || !issues.some((i) => i.severity === 'error') ? 'completed' : 'needs_review';
        doc.history = [...doc.history, { at: new Date().toISOString(), event: 'manual_correction', detail: { approved: !!body.approve, issues: issues.length } }];
        return this.repo.save(doc);
    }

    async reprocess(id: string) {
        const doc = await this.getOrFail(id);
        if (doc.status === 'processing' || doc.status === 'queued') throw new BadRequestException('Document is already being processed');
        doc.status = 'queued';
        doc.error = null;
        doc.history = [...doc.history, { at: new Date().toISOString(), event: 'reprocess_requested' }];
        await this.repo.save(doc);
        await this.enqueue(id);
        return { id, status: 'queued' };
    }

    async reprocessFailed() {
        const failed = await this.repo.findBy({ status: 'failed' });
        let requeued = 0;
        for (const d of failed) {
            if (d.error?.startsWith('Unsupported file type')) continue;
            await this.reprocess(d.id);
            requeued++;
        }
        return { requeued };
    }

    async search(q: string, mode: string, status?: string) {
        if (mode === 'semantic') {
            const hits = await this.vectors.search(q);
            if (!hits.length) return [];
            const docs = await this.repo.findBy({ id: In(hits.map((h) => h.documentId)) });
            const map = new Map(docs.map((d) => [d.id, d]));
            return hits.filter((h) => map.has(h.documentId)).map((h) => ({ ...map.get(h.documentId), score: h.score, snippet: h.snippet }));
        }
        return (await this.list({ q, status, limit: '100' })).items;
    }

    async reconcile(only?: string) {
        const rows = await this.repo.query(
            `SELECT d.id, d."originalName", d.metadata->>'type' AS type, x.inv
       FROM documents d,
            jsonb_array_elements(COALESCE(d.result->'invoices', '[]'::jsonb)) AS x(inv)
       WHERE d.status IN ('completed', 'needs_review') AND x.inv->>'invoice_number' IS NOT NULL`,
        );
        const groups = reconcile(rows.map((r: any) => ({ id: r.id, originalName: r.originalName, type: r.type, inv: r.inv })));
        return only === 'mismatch' ? groups.filter((g) => g.status === 'mismatch') : groups;
    }


    async stats() {
        const rows = await this.repo.query(`SELECT status, count(*)::int AS count, avg("processingMs")::int AS avg_ms FROM documents GROUP BY status`);
        const c: Record<string, number> = { queued: 0, processing: 0, completed: 0, needs_review: 0, failed: 0 };
        let sum = 0, n = 0;
        for (const r of rows) {
            c[r.status] = r.count;
            if (r.status === 'completed' || r.status === 'needs_review') { sum += (r.avg_ms ?? 0) * r.count; n += r.count; }
        }
        const total = Object.values(c).reduce((a, b) => a + b, 0);
        const finished = total - c.queued - c.processing;
        return {
            total, ...c,
            successRate: finished ? (c.completed + c.needs_review) / finished : null,
            failureRate: finished ? c.failed / finished : null,
            avgProcessingMs: n ? Math.round(sum / n) : null,
        };
    }
}