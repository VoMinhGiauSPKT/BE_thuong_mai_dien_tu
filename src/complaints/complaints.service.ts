import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Event } from '../events/entities/event.entity.js';
import { EventPayout } from '../payouts/entities/event-payout.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { AdminHandleComplaintDto } from './dto/admin-handle-complaint.dto.js';
import { CreateComplaintDto } from './dto/create-complaint.dto.js';
import { GetAdminComplaintsQueryDto } from './dto/get-admin-complaints-query.dto.js';
import { GetCustomerComplaintsQueryDto } from './dto/get-customer-complaints-query.dto.js';
import { UpdateComplaintDto } from './dto/update-complaint.dto.js';
import { ComplaintTicketTier } from './entities/complaint-ticket-tier.entity.js';
import { EventComplaint } from './entities/event-complaint.entity.js';
import {
  handleGetAdminComplaintById,
  handleGetAdminComplaints,
  handleResolveOrReceiveComplaint,
} from './helpers/admin-complaints.handler.js';
import {
  handleCreateCustomerComplaint,
  handleDeleteCustomerComplaint,
  handleGetCustomerComplaintByEvent,
  handleGetCustomerComplaintEvents,
  handleUpdateCustomerComplaint,
} from './helpers/customer-complaints.handler.js';

@Injectable()
export class ComplaintsService {
  constructor(
    @InjectRepository(EventComplaint)
    private readonly complaintRepo: Repository<EventComplaint>,
    @InjectRepository(ComplaintTicketTier)
    _complaintTierRepo: Repository<ComplaintTicketTier>,
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(EventPayout)
    private readonly payoutRepo: Repository<EventPayout>,
  ) {}

  private get customerRepos() {
    return {
      complaintRepo: this.complaintRepo,
      ticketRepo: this.ticketRepo,
      eventRepo: this.eventRepo,
      payoutRepo: this.payoutRepo,
    };
  }

  getCustomerComplaintEvents(
    userId: number,
    query: GetCustomerComplaintsQueryDto,
  ) {
    return handleGetCustomerComplaintEvents(this.customerRepos, userId, query);
  }

  getCustomerComplaintByEvent(userId: number, eventId: number) {
    return handleGetCustomerComplaintByEvent(
      this.customerRepos,
      userId,
      eventId,
    );
  }

  createComplaint(userId: number, dto: CreateComplaintDto) {
    return handleCreateCustomerComplaint(this.customerRepos, userId, dto);
  }

  updateMyComplaint(
    complaintId: number,
    userId: number,
    dto: UpdateComplaintDto,
  ) {
    return handleUpdateCustomerComplaint(
      this.customerRepos,
      complaintId,
      userId,
      dto,
    );
  }

  deleteMyComplaint(complaintId: number, userId: number) {
    return handleDeleteCustomerComplaint(
      this.complaintRepo,
      complaintId,
      userId,
    );
  }

  getAdminComplaints(query: GetAdminComplaintsQueryDto) {
    return handleGetAdminComplaints(this.complaintRepo, query);
  }

  getAdminComplaintById(complaintId: number) {
    return handleGetAdminComplaintById(this.complaintRepo, complaintId);
  }

  handleComplaint(
    complaintId: number,
    adminId: number,
    dto: AdminHandleComplaintDto,
  ) {
    return handleResolveOrReceiveComplaint(
      this.complaintRepo,
      complaintId,
      adminId,
      dto,
    );
  }
}
