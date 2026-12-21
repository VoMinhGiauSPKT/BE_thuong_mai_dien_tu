import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { toLikePattern } from '../common/utils/query.util.js';
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { SEARCH_SUGGESTIONS_LIMIT } from './search.constants.js';

@Injectable()
export class SearchService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
  ) {}

  async getSuggestions(keyword?: string) {
    if (!keyword) {
      return { categories: [], events: [] };
    }

    const pattern = toLikePattern(keyword);

    const [categories, events] = await Promise.all([
      this.categoryRepo
        .createQueryBuilder('category')
        .select(['category.id', 'category.name', 'category.slug'])
        .where('category.isActive = :isActive', { isActive: true })
        .andWhere('category.name LIKE :pattern', { pattern })
        .orderBy('category.name', 'ASC')
        .take(SEARCH_SUGGESTIONS_LIMIT)
        .getMany(),

      this.eventRepo
        .createQueryBuilder('event')
        .select([
          'event.id',
          'event.title',
          'event.slug',
          'event.bannerUrl',
          'event.city',
          'event.startTime',
        ])
        .where('event.status = :status', { status: EventStatus.PUBLISHED })
        .andWhere(
          '(event.title LIKE :pattern OR event.city LIKE :pattern OR event.venueName LIKE :pattern)',
          { pattern },
        )
        .orderBy('event.startTime', 'ASC')
        .take(SEARCH_SUGGESTIONS_LIMIT)
        .getMany(),
    ]);

    return { categories, events };
  }
}
