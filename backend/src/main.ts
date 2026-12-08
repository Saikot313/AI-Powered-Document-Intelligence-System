import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
    const app = await NestFactory.create<NestExpressApplication>(AppModule);
    app.enableCors();
    app.useBodyParser('json', { limit: '10mb' });
    await app.listen(4000, '0.0.0.0');
    console.log('API running on http://localhost:4000/api');
}
bootstrap();