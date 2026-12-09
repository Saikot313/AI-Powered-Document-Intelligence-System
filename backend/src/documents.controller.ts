import {
    BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query,
    UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { MAX_FILE_BYTES, UPLOAD_DIR } from './config';
import { DocumentsService } from './documents.service';

@Controller('api')
export class DocumentsController {
    constructor(private s: DocumentsService) { }

    @Post('documents')
    @UseInterceptors(
        FilesInterceptor('files', 200, {
            storage: diskStorage({
                destination: UPLOAD_DIR,
                filename: (_req, f, cb) => cb(null, randomUUID() + extname(f.originalname).toLowerCase()),
            }),
            limits: { fileSize: MAX_FILE_BYTES },
        }),
    )
    upload(@UploadedFiles() files: Express.Multer.File[]) {
        if (!files?.length) throw new BadRequestException('No files uploaded (multipart field name must be "files")');
        return this.s.create(files);
    }

    @Get('documents') list(@Query() q: any) { return this.s.list(q); }

    @Post('documents/reprocess-failed') reprocessFailed() { return this.s.reprocessFailed(); }

    @Get('documents/:id') get(@Param('id', ParseUUIDPipe) id: string) { return this.s.detail(id); }

    @Get('documents/:id/status') status(@Param('id', ParseUUIDPipe) id: string) { return this.s.status(id); }

    @Patch('documents/:id/corrections')
    correct(@Param('id', ParseUUIDPipe) id: string, @Body() body: any) { return this.s.correct(id, body); }

    @Post('documents/:id/reprocess') reprocess(@Param('id', ParseUUIDPipe) id: string) { return this.s.reprocess(id); }

    @Get('search')
    search(@Query('q') q: string, @Query('mode') mode = 'keyword', @Query('status') status?: string) {
        if (!q?.trim()) throw new BadRequestException('q is required');
        return this.s.search(q.trim(), mode, status);
    }

    @Get('stats') stats() { return this.s.stats(); }
    @Get('reconcile') reconcile(@Query('only') only?: string) { return this.s.reconcile(only); }
}