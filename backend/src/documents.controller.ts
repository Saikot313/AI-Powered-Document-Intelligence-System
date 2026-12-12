import {
    BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query,
    UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { MAX_FILE_BYTES, UPLOAD_DIR } from './config';
import { DocumentsService } from './documents.service';
import { RateLimitGuard } from './rate-limit.guard';

@Controller('api')
export class DocumentsController {
    constructor(private s: DocumentsService) { }

    @Post('documents')
    @UseGuards(RateLimitGuard)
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

    @Post('documents/reprocess-failed') @UseGuards(RateLimitGuard) reprocessFailed() { return this.s.reprocessFailed(); }

    @Get('documents/:id') get(@Param('id', ParseUUIDPipe) id: string) { return this.s.detail(id); }

    @Get('documents/:id/status') status(@Param('id', ParseUUIDPipe) id: string) { return this.s.status(id); }

    @Patch('documents/:id/corrections')
    correct(@Param('id', ParseUUIDPipe) id: string, @Body() body: any) { return this.s.correct(id, body); }

    @Post('documents/:id/reprocess') @UseGuards(RateLimitGuard) reprocess(@Param('id', ParseUUIDPipe) id: string) { return this.s.reprocess(id); }

    @Get('search')
    @UseGuards(RateLimitGuard)
    search(@Query('q') q: string, @Query('mode') mode = 'keyword', @Query('status') status?: string) {
        if (!q?.trim()) throw new BadRequestException('q is required');
        return this.s.search(q.trim(), mode, status);
    }

    @Get('reconcile') reconcile(@Query('only') only?: string) { return this.s.reconcile(only); }

    @Get('stats') stats() { return this.s.stats(); }
}