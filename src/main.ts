import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import cookieParser from 'cookie-parser';

async function bootstrap() {

  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  // dùng để đọc cookie
  app.use(cookieParser());

  // Cho phép Next.js (cổng 3000) gọi API sang NestJS (cổng 4000)
  app.enableCors({
    origin: 'http://localhost:3000',
    credentials: true,
  });

  // Tự động kiểm tra dữ liệu DTO đầu vào cho toàn bộ API
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = process.env.PORT ?? 4000;
  await app.listen(port);
  console.log(`BE dang chay: http://localhost:${port}`);
}
await bootstrap();