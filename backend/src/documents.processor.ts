import { Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Job, UnrecoverableError } from 'bullmq';
import { Repository } from 'typeorm';
import { DocumentEntity } from './document.entity';
import { ExtractionService } from './extraction.service';
import { OcrClient } from './ocr-client.service';
import { ValidationService } from './validation.service';
import { VectorService } from './vector.service';
import { checkGrounding } from './grounding';

@Processor('documents', { concurrency: Number(process.env.WORKER_CONCURRENCY ?? 2) })
export class DocumentsProcessor extends WorkerHost {
    constructor(
        @InjectRepository(DocumentEntity) private repo: Repository<DocumentEntity>,
        private ocr: OcrClient,
        private extraction: ExtractionService,
        private validation: ValidationService,
        private vectors: VectorService,
    ) {
        super();
    }

    private log(doc: DocumentEntity, event: string, detail?: any) {
        doc.history = [...(doc.history ?? []), { at: new Date().toISOString(), event, detail }];
    }

    async process(job: Job<{ id: string }>) {
        const doc = await this.repo.findOneBy({ id: job.data.id });
        if (!doc) return;
        const t0 = Date.now();

        doc.status = 'processing';
        doc.error = null;
        this.log(doc, 'processing_started', { attempt: job.attemptsMade + 1 });
        await this.repo.save(doc);

        try {
            const ext = await this.ocr.extract(doc.storedPath);
            if (!ext.pages.some((p) => p.text.trim())) throw new Error('No readable text found (blank or unreadable document)');
            const text = ext.pages.map((p) => `[page ${p.page}]\n${p.text}`).join('\n\n');
            doc.extractedText = text;
            doc.metadata = { ...ext.meta, warnings: ext.warnings };
            this.log(doc, 'text_extracted', { pages: ext.pages.length, ocrPages: ext.meta?.ocr_pages ?? 0, warnings: ext.warnings.length });
            await this.repo.save(doc);

            const { invoices, truncated } = await this.extraction.extract(ext.pages);

            const issues = await this.validation.validateAll(invoices, doc.id);
            issues.push(...checkGrounding(invoices, text));
            if (truncated) {
                issues.push({
                    invoiceIndex: -1, field: 'document', code: 'TRUNCATED_EXTRACTION', severity: 'error',
                    message: `Only the first ${truncated.analysed} of ${truncated.total} text sections were analysed; some invoices may be missing`,
                });
            }

            doc.result = { invoices };
            doc.validationErrors = issues;
            doc.status = issues.some((i) => i.severity === 'error') ? 'needs_review' : 'completed';
            this.log(doc, 'extracted_and_validated', { invoices: invoices.length, issues: issues.length, status: doc.status });

            try {
                await this.vectors.index(doc.id, text);
            } catch (e: any) {
                this.log(doc, 'semantic_indexing_failed', { error: e.message });
            }

            doc.processingMs = Date.now() - t0;
            await this.repo.save(doc);
        } catch (e: any) {
            const maxAttempts = job.opts.attempts ?? 1;
            const willRetry = !(e instanceof UnrecoverableError) && job.attemptsMade + 1 < maxAttempts;
            doc.status = willRetry ? 'queued' : 'failed';
            doc.error = e.message;
            doc.processingMs = Date.now() - t0;
            this.log(doc, willRetry ? 'attempt_failed_will_retry' : 'failed', { error: e.message });
            await this.repo.save(doc);
            throw e;
        }
    }
}