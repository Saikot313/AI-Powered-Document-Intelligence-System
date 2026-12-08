import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { DocStatus, HistoryEvent, Invoice, ValidationIssue } from './types';

@Entity('documents')
export class DocumentEntity {
    @PrimaryGeneratedColumn('uuid') id: string;

    @Column({ type: 'varchar' }) originalName: string;
    @Column({ type: 'varchar' }) storedPath: string;
    @Column({ type: 'varchar', nullable: true }) mimeType: string | null;
    @Column({ type: 'bigint', default: 0, transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
    size: number;

    @Index() @Column({ type: 'varchar', default: 'queued' }) status: DocStatus;

    @Column({ type: 'text', nullable: true, select: false }) extractedText: string | null;
    @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) metadata: any;
    @Column({ type: 'jsonb', nullable: true }) result: { invoices: Invoice[] } | null;
    @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) validationErrors: ValidationIssue[];
    @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) history: HistoryEvent[];
    @Column({ type: 'text', nullable: true }) error: string | null;
    @Column({ type: 'int', nullable: true }) processingMs: number | null;

    @CreateDateColumn() createdAt: Date;
    @UpdateDateColumn() updatedAt: Date;
}