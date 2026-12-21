import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { EventsModule } from '../events/events.module.js';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';

@Module({
  imports: [CategoriesModule, EventsModule],
  controllers: [SearchController],
  providers: [SearchService],
})
export class SearchModule {}
