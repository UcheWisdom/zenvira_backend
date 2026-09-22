/*
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });

  app.setGlobalPrefix('api');
  app.use(cookieParser());

  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const port = process.env.PORT ?? 4000;
  await app.listen(port, '0.0.0.0');
  console.log(`Zenvira API running on http://0.0.0.0:${port}/api`);
}

bootstrap();
*/


import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import * as fs from 'fs';
import * as yaml from 'js-yaml';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
    const app = await NestFactory.create(AppModule, { rawBody: true });

    app.setGlobalPrefix('api');
    app.use(cookieParser());

    app.enableCors({
        origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
        credentials: true,
    });

    app.useGlobalPipes(
        new ValidationPipe({
            whitelist: true,
            forbidNonWhitelisted: true,
            transform: true,
        }),
    );

    app.useGlobalFilters(new AllExceptionsFilter());

    // --- Swagger & YAML Setup ---
    const config = new DocumentBuilder()
        .setTitle('Zenvira API')
        .setDescription('API documentation for Zenvira')
        .setVersion('1.0')
        .addBearerAuth() // Optional: add if you use JWT Auth
        .build();

    const document = SwaggerModule.createDocument(app, config);

    // 1. Mount Interactive Swagger UI at /api/docs
    SwaggerModule.setup('api/docs', app, document);

    // 2. Convert to YAML and save to root directory
    const yamlDocument = yaml.dump(document);
    fs.writeFileSync('./swagger.yaml', yamlDocument);

    // 3. Expose raw YAML endpoint at /api/docs-yaml
    app.getHttpAdapter().get('/api/docs-yaml', (req, res) => {
        res.type('text/yaml');
        res.send(yamlDocument);
    });
    // ----------------------------

    const port = process.env.PORT ?? 4000;
    await app.listen(port, '0.0.0.0');
    console.log(`Zenvira API running on http://0.0.0.0:${port}/api`);
    console.log(`Swagger UI available at http://localhost:${port}/api/docs`);
    console.log(`Swagger YAML available at http://localhost:${port}/api/docs-yaml`);
}
bootstrap();
