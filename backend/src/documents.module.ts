import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DocumentEntity } from './document.entity';
import { DocumentsController } from './documents.controller';
import { DocumentsProcessor } from './documents.processor';
import { DocumentsService } from './documents.service';
import { ExtractionService } from './extraction.service';
import { OcrClient } from './ocr-client.service';
import { ValidationService } from './validation.service';
import { VectorService } from './vector.service';

@Module({
    imports: [TypeOrmModule.forFeature([DocumentEntity]), BullModule.registerQueue({ name: 'documents' })],
    controllers: [DocumentsController],
    providers: [DocumentsService, DocumentsProcessor, OcrClient, ExtractionService, ValidationService, VectorService],
})
export class DocumentsModule { }