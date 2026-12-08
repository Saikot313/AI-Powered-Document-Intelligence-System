import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DocumentEntity } from './document.entity';
import { DocumentsModule } from './documents.module';

@Module({
    imports: [
        TypeOrmModule.forRoot({
            type: 'postgres',
            url: process.env.DATABASE_URL ?? 'postgres://docint:docint@localhost:5432/docint',
            entities: [DocumentEntity],
            synchronize: true,
        }),
        BullModule.forRoot({
            connection: { host: process.env.REDIS_HOST ?? 'localhost', port: Number(process.env.REDIS_PORT ?? 6379) },
        }),
        DocumentsModule,
    ],
})
export class AppModule { }