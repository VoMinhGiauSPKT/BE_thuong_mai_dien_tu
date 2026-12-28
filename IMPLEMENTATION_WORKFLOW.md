# IMPLEMENTATION_WORKFLOW.md

> **Mục tiêu:** Kế hoạch chuyển đổi & triển khai hoàn chỉnh hệ thống **Khiếu nại Sau Sự kiện (3 bên: Customer / Organizer / Admin)** trên Backend (`f:\betmdt`) và Frontend (`f:\fetmdt`), tuân thủ đầy đủ [AGENTS.md](./AGENTS.md) và [ACCEPTANCE_CRITERIA.md](./ACCEPTANCE_CRITERIA.md).

---

## Tổng quan kiến trúc & Chiến lược chuyển đổi

### 1. Chuyển đổi từ `reviews` → `complaints` (An toàn schema, không tự ý xóa DB)
- **Backend (`f:\betmdt`):**
  - Gỡ bỏ `ReviewsModule` và xóa thư mục code `src/reviews/`, bỏ `CLOUDINARY_REVIEW_FOLDER` không còn dùng trong `src/uploads/uploads.constants.ts`.
  - Tạo package/module mới độc lập: **`src/complaints/`** (`ComplaintsModule`, 2 bảng mới **`event_complaints`** và **`complaint_ticket_tiers`**).
  - **Đồng bộ DB an toàn (Migration):** Không dùng auto-sync ngầm hoặc tự ý `DROP TABLE event_reviews`. Chuyển `synchronize` sang cờ cấu hình an toàn (`DB_SYNCHRONIZE=true` hoặc tắt `false`), tạo `src/database/data-source.ts` + file migration tường minh tạo 2 bảng mới, kiểm tra SQL trước và **chỉ chạy trên DB dev sau khi có backup (`mysqldump`) và xác nhận của người dùng** (giữ nguyên bảng `event_reviews` cũ).
  - Trong `src/uploads/uploads.constants.ts`: thay bằng `CLOUDINARY_COMPLAINT_FOLDER = 'eventhub/complaints'`.
- **Frontend (`f:\fetmdt`):**
  - Gỡ bỏ toàn bộ file prototype của `reviews`: `types/review.ts`, `services/reviews.service.ts`, `components/shared/star-rating.tsx`, `components/shared/review-shared.tsx`, `app/(main)/profile/reviews/`, `components/profile/reviews/`, `app/organizer/reviews/`, `components/organizer/reviews/`.
  - Cập nhật `ProfileSidebar`, `OrganizerSidebar`, `AdminSidebar` và `MyTicketsClient` trỏ sang `complaints`.

### 2. Nguyên tắc thiết kế cốt lõi (theo `ACCEPTANCE_CRITERIA.md`)
- **Không sao (`rating`):** Bỏ hoàn toàn mọi trường/biểu tượng đánh giá sao.
- **Tối đa 1 ảnh (`imageUrl: string | null`):** Đơn giản hóa upload & hiển thị 1 ảnh minh chứng duy nhất.
- **Hạng vé lưu ID + Snapshot (chuẩn giống `order_items`):** Đồng nhất giao diện chọn hạng vé dạng checkbox cho cả trường hợp 1 hạng vé lẫn ≥ 2 hạng vé (bắt buộc tích ít nhất 1); lưu qua bảng trung gian `complaint_ticket_tiers` (`complaint_id` CASCADE, `ticket_tier_id` nullable `SET NULL`, `tier_name_snapshot`), vừa lọc theo `tierId` chuẩn ở BE và pre-select đúng khi Customer sửa, vừa bảo toàn tên hạng vé lịch sử nếu tier bị đổi tên hoặc xóa.
- **Lọc theo danh mục (`categoryId`), Endpoint rõ ràng & Phân trang 3 bên:** Chốt cặp API Customer `GET /complaints/my/events` (danh sách) + `GET /complaints/my/events/:eventId` (chi tiết); cả 3 API danh sách đều phân trang chuẩn `PaginationQueryDto` + `meta`; Customer lọc theo `categoryId` lấy từ `GET /categories`.
- **Trạng thái chỉ Admin thao tác & Mô hình Admin đứng giữa:** Admin đứng giữa làm việc với BTC và xử lý (`PENDING` → `PROCESSING` → `RESOLVED`) kèm chọn phương án (`ComplaintResolutionType`: Hoàn tiền / Đền bù vé / Giải thích / Từ chối) và nhập `adminReply`. Organizer chỉ xem khiếu nại thuộc sự kiện mình và xem kết quả/phản hồi của Admin sau khi xử lý xong (không có chức năng BTC tự phản hồi). **Khóa sửa/xóa bên Customer ngay khi `status !== PENDING`**.
- **UI Customer không dùng popup & đồng bộ bảng Admin:** `ProfileSidebar` dẫn tới `/profile/complaints` dùng đúng `DataTable` + `DataTableToolbar` + `DataTablePagination` (`useServerTableFetch`) giống Admin; bấm chọn sự kiện mở `/profile/complaints/[eventId]` chiếm toàn bộ vùng phải (`SidebarInset`) với Breadcrumb 3 cấp.
- **UI Admin dùng `DataTable`:** Tái sử dụng bộ `DataTable` của trang *Quản lý Người dùng*.

### 3. Quy tắc thực thi theo từng pha (Bắt buộc tách lượt, không gộp 5 pha trong 1 lần)
1. **Pha 1 — Chỉ Backend:** Code module `src/complaints/`, `data-source.ts` + file migration SQL, gỡ `src/reviews/`, chạy `npm run build`, `npm run lint`, `npm test` → dừng báo cáo & gửi SQL migration chờ xác nhận.
2. **Pha 2 — Chỉ Customer Frontend:** Dọn UI `reviews` cũ, tạo shared + Customer UI (`/profile/complaints`, `/profile/complaints/[eventId]`), kiểm tra `lint`, `tsc --noEmit` và tích hợp API Customer → dừng báo cáo.
3. **Pha 3 — Chỉ Organizer Frontend:** Dựng `/organizer/complaints`, kiểm tra `lint`, `tsc --noEmit` và tích hợp API Organizer → dừng báo cáo.
4. **Pha 4 — Chỉ Admin Frontend:** Dựng `/admin/complaints` (`DataTable`), kiểm tra `lint`, `tsc --noEmit` và tích hợp API Admin → dừng báo cáo.
5. **Pha 5 — Kiểm thử End-to-End (E2E) & Nghiệm thu:** Sau khi người dùng xác nhận backup DB dev và chạy migration, test E2E đủ 3 luồng + chạy chốt Verification Gate toàn dự án.

---

## Pha 1 — Backend (`f:\betmdt\src\complaints\`)

### Bước 1.1: Chuẩn bị Upload & Dọn module cũ
- Cập nhật `src/uploads/uploads.constants.ts`: thay `CLOUDINARY_REVIEW_FOLDER` bằng `CLOUDINARY_COMPLAINT_FOLDER = 'eventhub/complaints'`.
- Gỡ `ReviewsModule` khỏi `src/app.module.ts` và xóa `src/reviews/`.

### Bước 1.2: Tạo Enums, Constants & Entity
1. **`src/complaints/enums/complaint-status.enum.ts`**
   - `ComplaintStatus`: `PENDING`, `PROCESSING`, `RESOLVED`.
   - `ComplaintResolutionType`: `REFUND`, `VOUCHER_COMPENSATION`, `EXPLANATION`, `REJECTED`.
2. **`src/complaints/complaints.constants.ts`**
   - `DEFAULT_COMPLAINTS_PER_PAGE = 10`
   - `MIN_COMPLAINT_TITLE_LENGTH = 5`, `MAX_COMPLAINT_TITLE_LENGTH = 150`
   - `MIN_COMPLAINT_CONTENT_LENGTH = 10`, `MAX_COMPLAINT_CONTENT_LENGTH = 2000`
   - `REVIEWABLE_EVENT_STATUSES = [EventStatus.PUBLISHED, EventStatus.COMPLETED]`
   - `COMPLAINT_SORT_COLUMNS = { createdAt: 'complaint.createdAt', updatedAt: 'complaint.updatedAt', status: 'complaint.status' }`
3. **`src/complaints/entities/event-complaint.entity.ts`** (`@Entity('event_complaints')`)
   - `@Unique(['userId', 'eventId'])`
   - `@Index(['eventId', 'status', 'createdAt'])`, `@Index(['userId', 'createdAt'])`, `@Index(['status', 'createdAt'])`
   - Cột & Quan hệ:
     - `id`, `userId` (`ManyToOne -> User`), `eventId` (`ManyToOne -> Event`)
     - `title` (`varchar(150)`), `content` (`text`)
     - `complaintTicketTiers` (`@OneToMany(() => ComplaintTicketTier, (item) => item.complaint, { cascade: ['insert'] })`)
     - `imageUrl` (`varchar(500)`, nullable) — **tối đa 1 ảnh**
     - `status` (`enum: ComplaintStatus`, default `PENDING`)
     - `resolutionType` (`enum: ComplaintResolutionType`, nullable)
     - `organizerReply` — đã gỡ bỏ (Admin đứng giữa xử lý)
     - `adminReply` (`text`, nullable), `adminRepliedAt` (`datetime`, nullable)
     - `handledBy` (`int`, nullable, `ManyToOne -> User` `SET NULL`), `handledAt` (`datetime`, nullable)
     - `createdAt`, `updatedAt`
4. **`src/complaints/entities/complaint-ticket-tier.entity.ts`** (`@Entity('complaint_ticket_tiers')`)
   - `@Unique(['complaintId', 'ticketTierId'])`
   - `@Index(['ticketTierId'])`
   - Cột:
     - `id`
     - `complaintId` (`int`, `ManyToOne -> EventComplaint`, `{ onDelete: 'CASCADE' }`)
     - `ticketTierId` (`int`, `nullable: true`, `ManyToOne -> TicketTier`, `{ onDelete: 'SET NULL' }`)
     - `tierNameSnapshot` (`name: 'tier_name_snapshot'`, `varchar(100)`) — snapshot tên hạng vé tại thời điểm gửi/cập nhật khiếu nại
     - `createdAt`

### Bước 1.3: DTOs (`src/complaints/dto/`)
- **`create-complaint.dto.ts` & `update-complaint.dto.ts`**:
  - Dùng chung `ComplaintOptionalFieldsDto`:
    - `selectedTierIds?: number[]` (`@ArrayMinSize(1)`, `@ArrayUnique`, `@IsInt({ each: true })`)
    - `imageUrl?: string | null` (`@Transform(trimToNull)`, `@MaxLength(MAX_IMAGE_URL_LENGTH)`, `@Matches(IMAGE_URL_REGEX)`)
  - `CreateComplaintDto`: thêm `eventId` (`int >= 1`), `title` (`5..150` ký tự), `content` (`10..2000` ký tự).
  - `UpdateComplaintDto`: `title?`, `content?`, `selectedTierIds?`, `imageUrl?` (tất cả optional).
- **`get-customer-complaints-query.dto.ts`**: kế thừa `PaginationQueryDto`, thêm `search?: string`, `categoryId?: number` (`int >= 1`).
- **`get-organizer-complaints-query.dto.ts`**: kế thừa `PaginationQueryDto`, thêm `search?: string`, `eventId?: number`, `tierId?: number` (`int >= 1`), `handlingStatus?: 'pending' | 'resolved'`.
- **`get-admin-complaints-query.dto.ts`**: kế thừa `PaginationQueryDto`, thêm `search?: string`, `status?: ComplaintStatus[]` (hoặc single/array via `parseOptionalStringArray`), `resolutionType?: ComplaintResolutionType`, `eventId?: number`, `organizerId?: number`.
- **`admin-handle-complaint.dto.ts`**:
  - `status`: `ComplaintStatus.PROCESSING | ComplaintStatus.RESOLVED` (không cho rollback về `PENDING` hoặc tùy nghiệp vụ).
  - `resolutionType?: ComplaintResolutionType` (tùy chọn khi `PROCESSING`, khuyến khích/bắt buộc rõ khi `RESOLVED`).
  - `adminReply?: string | null` (nếu `status === RESOLVED` bắt buộc không rỗng để người dùng biết kết quả như hoàn tiền/bù vé!).

### Bước 1.4: Serializers, Service, Controllers & Module
1. **`complaints.serializer.ts`**:
   - Tách helper dùng chung `serializeComplaintEvent(event)` (gồm cả `category: { id, name, slug }` và `organizerName`) và `serializeComplaintTiers(complaint)` trả `{ attendedTiers: { tierId: number | null; tierName: string }[], attendedTierNames: string[] }` lấy từ `complaint.complaintTicketTiers` (`tierNameSnapshot`).
   - `serializeCustomerComplaint(complaint)`:
     - Trả `id`, `eventId`, `title`, `content`, `attendedTiers`, `attendedTierNames`, `imageUrl`, `isLocked`, `resolutionType`, `adminReply`, `adminRepliedAt`, `canEdit`, `canDelete` (khóa khi `status !== ComplaintStatus.PENDING`).
   - `serializeOrganizerComplaint(complaint)`:
     - Chỉ trả `complainer: { id, fullName }` (ẩn `email`/`phone`), `event`, `attendedTiers`, `attendedTierNames`, `title`, `content`, `imageUrl`, `status`, `resolutionType`, `adminReply`, `adminRepliedAt`.
   - `serializeAdminComplaint(complaint)`:
     - Trả đủ `complainer: { id, fullName, email }`, `event` (kèm `organizer: { id, organizationName, fullName }`), `handler: { id, fullName }`, `attendedTiers`, `attendedTierNames`, `status`, `resolutionType`, `adminReply`, `adminRepliedAt`, `handledAt`.
2. **`complaints.service.ts`**:
   - **`getUsedEventAttendanceMap(userId, options)`**: tái sử dụng mẫu đã test (`TicketStatus.USED`, `event.organizerId !== userId`, `event.status IN [PUBLISHED, COMPLETED]`, lọc thêm `categoryId` trên `event.categoryId = :categoryId` và `search`).
   - **`getCustomerComplaintEvents(userId, query)`**: gom theo `DISTINCT eventId` từ `TicketStatus.USED` (áp dụng lọc `categoryId`, `search`), gắn kèm `usedTiers` và bản ghi `EventComplaint` hiện có của `(userId, eventId)` nếu đã gửi (join `complaintTicketTiers`), **phân trang** bằng `offset/perPage` -> `{ data, meta }`.
   - **`getCustomerComplaintByEvent(userId, eventId)`**: kiểm tra event hợp lệ (`event.organizerId !== userId`, có vé `USED` -> nếu vi phạm trả `403` đúng rule), trả chi tiết 1 sự kiện + `usedTiers` + `complaint` hiện tại (nếu có) để render vùng phải `/profile/complaints/[eventId]`.
   - **`createComplaint(userId, dto)`**: kiểm tra event, chặn tự khiếu nại (`403`), bắt buộc có vé `USED` (`403`), chống trùng (`409` + `isDuplicateEntryError`), validate `selectedTierIds` (`400`), lưu trong transaction cả `EventComplaint` (`imageUrl ?? null`) lẫn các dòng snapshot `ComplaintTicketTier` (`ticketTierId`, `tierNameSnapshot = tier.name`).
   - **`updateMyComplaint(id, userId, dto)`** & **`deleteMyComplaint(id, userId)`**: kiểm tra ownership (`403`), chặn khi `status !== ComplaintStatus.PENDING` (`403`); nếu sửa `selectedTierIds` thì cập nhật đồng bộ lại tập bản ghi `ComplaintTicketTier` trong transaction.
   - **`getOrganizerComplaints(organizerId, query)`**: scoped `event.organizerId = organizerId`, trả `{ summary: { totalComplaints, pendingCount, resolvedCount }, events, tiers, data, meta }` (`pendingCount` tính tổng `PENDING + PROCESSING`, `tiers: { id, name }[]` chỉ load & `tierId` chỉ lọc qua `JOIN/EXISTS complaintTicketTiers` khi `eventId` thuộc organizer được chọn; lọc thêm `handlingStatus`).
   - **`getAdminComplaints(query)`**: query `EventComplaint` join `event` (`organizer`, `category`), `user` (`complainer`), `handler`, `complaintTicketTiers`, lọc `status`, `resolutionType`, `organizerId`, `eventId`, `search`, phân trang qua `paginateQuery`.
   - **`handleComplaint(id, adminId, dto)`**: validate `status === RESOLVED` phải có `adminReply`, cập nhật `status`, `resolutionType`, `adminReply`, `adminRepliedAt`, `handledBy`, `handledAt`.
3. **Bảng ánh xạ Endpoint ↔ Controller ↔ Service (`complaints.controller.ts`):**
   - **Customer (`MyComplaintsController` — `@Controller('complaints')`):**
     - `POST /complaints/upload-image` → `uploadImage()` → `UploadsService.uploadComplaintImage()`
     - `GET /complaints/my/events` → `getMyComplaintEvents(currentUser, query)` → `ComplaintsService.getCustomerComplaintEvents()`
     - `GET /complaints/my/events/:eventId` → `getMyComplaintByEvent(currentUser, eventId)` → `ComplaintsService.getCustomerComplaintByEvent()`
     - `POST /complaints` → `createComplaint(currentUser, dto)` → `ComplaintsService.createComplaint()`
     - `PATCH /complaints/:id` → `updateMyComplaint(currentUser, id, dto)` → `ComplaintsService.updateMyComplaint()`
     - `DELETE /complaints/:id` → `deleteMyComplaint(currentUser, id)` → `ComplaintsService.deleteMyComplaint()`
   - **Organizer (`OrganizerComplaintsController` — `@Controller('organizer/complaints')`, `@Roles(UserRole.ORGANIZER)`):**
     - `GET /organizer/complaints` → `getOrganizerComplaints(currentUser, query)` → `ComplaintsService.getOrganizerComplaints()`
   - **Admin (`AdminComplaintsController` — `@Controller('admin/complaints')`, `@Roles(UserRole.ADMIN)`):**
     - `GET /admin/complaints` → `getAdminComplaints(query)` → `ComplaintsService.getAdminComplaints()`
     - `PATCH /admin/complaints/:id/handle` → `handleComplaint(currentUser, id, dto)` → `ComplaintsService.handleComplaint()`
4. **`complaints.module.ts` & `app.module.ts`**:
   - Import `TypeOrmModule.forFeature([EventComplaint, ComplaintTicketTier, Ticket, TicketTier, Event])` và `UploadsModule`.
   - Đăng ký `ComplaintsModule` trong `AppModule`.
5. **`complaints.service.spec.ts`**:
   - Unit test với Vitest `vi.fn()` cover đủ: `categoryId` filter + pagination trên `getCustomerComplaintEvents`, `getCustomerComplaintByEvent` (`403` khi self-complaint/chưa `USED`), snapshot `complaintTicketTiers` khi tạo/sửa (giữ tên cũ dù `TicketTier` đổi tên), duplicate `409`, khóa sửa/xóa khi `status !== PENDING` hoặc `organizerReply !== null`, Organizer lọc theo `tierId` & IDOR reply block, Admin `handleComplaint` (`PROCESSING` vs `RESOLVED` thiếu `adminReply` bị `400`).

### Bước 1.5: Migration DB & Cơ chế tự đồng bộ cho cả nhóm khi `git pull`
- Tạo `src/database/migrations/1798100000000-InitCoreSchema.ts` (baseline `CREATE TABLE IF NOT EXISTS` cho 8 bảng gốc) và `src/database/migrations/1798200000000-CreateComplaintsTables.ts` (tạo 2 bảng mới `event_complaints` và `complaint_ticket_tiers`, **giữ nguyên `event_reviews` cũ**, không `DROP TABLE`), export qua `src/database/migrations/index.ts`.
- Tạo `src/database/data-source.ts` và thêm script `typeorm`, `migration:run`, `migration:show`, `migration:revert` vào `package.json`.
- Trong `src/app.module.ts`: giữ `synchronize: config.get('DB_SYNCHRONIZE') === 'true'` (mặc định `false`), đồng thời gắn `migrations: DB_MIGRATIONS` và `migrationsRun: config.get('DB_MIGRATIONS_RUN', 'true') !== 'false'`. Thành viên trong team chỉ cần `git pull` và chạy `npm run start:dev` là NestJS tự chạy các migration còn thiếu mà không cần lệnh tay hay lo mất dữ liệu.

> **Cổng hoàn thành Pha 1 (Dừng & Báo cáo):** Chỉ triển khai Backend (`f:\betmdt`) và xuất file migration SQL (chưa chạy lên DB khi chưa có backup & xác nhận). Bắt buộc chạy pass `npm run build`, `npm run lint` (`0 warnings`, `0 errors`) và `npm test` rồi dừng chờ lệnh sang Pha 2.

---

## Pha 2 — Frontend: Shared & Customer Workspace (`f:\fetmdt`)

### Bước 2.1: Types, Service & Constants
- Dọn toàn bộ file `reviews` cũ ở FE.
- Cập nhật `lib/constants.ts`: thêm `COMPLAINT_STATUS_DISPLAY`, `COMPLAINT_RESOLUTION_DISPLAY`, `MAX_COMPLAINT_TITLE_LENGTH`, `MAX_COMPLAINT_CONTENT_LENGTH`.
- Tạo `types/complaint.ts` và `services/complaints.service.ts` (dùng `apiFetch` & `buildQueryString`; Customer gọi đúng cặp `/complaints/my/events` và `/complaints/my/events/:eventId`).

### Bước 2.2: Shared Components (`components/shared/complaint-shared.tsx`)
- `ComplaintStatusBadge` (dùng `COMPLAINT_STATUS_DISPLAY` cho Admin/Organizer).
- `ComplaintImageBox` (hiển thị **1 ảnh** minh chứng thumbnail + click mở Dialog Lightbox phóng to).
- `ComplaintRepliesSection` (hiển thị **Phương án giải quyết** như *Hoàn tiền* + nội dung phản hồi từ Admin & Nhà tổ chức).

### Bước 2.3: Customer Workspace (`ProfileSidebar` + `/profile/complaints`)
- **Sidebar (`components/profile/profile-sidebar.tsx`):**
  - Thay mục `/profile/reviews` thành `Khiếu nại` (`/profile/complaints`, icon `MessageSquareWarning`), giữ sidebar gọn sạch (không nhồi lọc/danh sách con trong sidebar).
  - Cập nhật `ProfileHeader` Breadcrumb hiển thị cấp con: **`Tài khoản > Khiếu nại > <Tên sự kiện>`**.
- **Trang & Route:**
  - `app/(main)/profile/complaints/page.tsx`: bọc `<RoleGuard allowedRoles={['CUSTOMER', 'ORGANIZER']}>` + `<Suspense fallback={<DataTableSkeleton ... />} />`, render `CustomerComplaintsList` dùng đúng **`DataTableToolbar` + `DataTablePagination` (`useServerTableFetch`)** đồng bộ Admin, kết hợp thẻ danh sách kích thước lớn ngang chuẩn `Vé của tôi` (ảnh 16:9 `sm:h-24 sm:w-40`, `text-base font-bold`, lọc `categoryId` + `search` + phân trang ngay trong trang).
  - `app/(main)/profile/complaints/[eventId]/page.tsx`: dùng Next.js 16 async `params: Promise<{ eventId: string }>` (giống chuẩn `app/(main)/profile/tickets/[eventId]/page.tsx`), gọi `GET /complaints/my/events/:eventId` và render trực tiếp form/chi tiết khiếu nại **chiếm toàn bộ vùng phải màn hình (`SidebarInset`), không dùng popup `Dialog`**:
    - Nếu chưa gửi khiếu nại: form chọn hạng vé (cụm checkbox đồng nhất cho cả 1 hoặc ≥ 2 hạng `USED`, bắt buộc tích ít nhất 1), nhập Tiêu đề, Nội dung, upload **1 ảnh**, bấm *Gửi khiếu nại*.
    - Nếu đã gửi: hiển thị chi tiết đã gửi (hiển thị tên hạng vé từ snapshot `attendedTiers`) + khối **Kết quả xử lý & Phản hồi** (phương án giải quyết như Hoàn tiền, nội dung từ Admin/BTC); nếu `canEdit === true` (`status === PENDING && organizerReply === null`) cho phép bấm chuyển sang chế độ sửa tại chỗ (pre-select hạng vé theo `attendedTiers.map(t => t.tierId)`) hoặc xóa; nếu đã có phản hồi BTC hoặc Admin tiếp nhận (`PROCESSING`/`RESOLVED`) thì khóa hoàn toàn sửa/xóa.
- Cập nhật `components/profile/my-tickets-client.tsx`: đổi nút tắt sang `/profile/complaints/${group.eventId}`.

> **Cổng hoàn thành Pha 2 (Dừng & Báo cáo):** Chỉ triển khai Customer Frontend + Shared (`f:\fetmdt`) và dọn file `reviews` cũ; kiểm tra `npm run lint`, `npx tsc --noEmit` và đối chiếu tích hợp API (`GET /complaints/my/events`, `GET /complaints/my/events/:eventId`, `POST/PATCH/DELETE /complaints`, `POST /complaints/upload-image`) rồi dừng chờ lệnh sang Pha 3.

---

## Pha 3 — Frontend: Organizer Workspace (`/organizer/complaints`)

- Cập nhật `components/organizer/organizer-sidebar.tsx`: đổi sang mục `Khiếu nại` (`/organizer/complaints`).
- Tạo `app/organizer/complaints/page.tsx` (`<RoleGuard allowedRoles={['ORGANIZER']}>`).
- Tạo `components/organizer/complaints/organizer-complaints-client.tsx` (read-only):
  - Hàng trên cùng: Tiêu đề + Search + Dropdown Sự kiện + Dropdown Hạng ghế (`tierId`, chỉ hiện khi đã chọn Sự kiện).
  - 3 thẻ KPI không sao (`Tổng khiếu nại`, `Chờ được xử lý`, `Đã được xử lý`).
  - Dùng `Tabs` (`@base-ui/react/tabs` có sẵn) lọc: `Tất cả`, `Chờ được xử lý`, `Đã được xử lý`.
  - Danh sách thẻ khiếu nại (tên khách không lộ email, badge 2 mức `Chờ được xử lý` / `Đã được xử lý`, sự kiện, hạng vé, tiêu đề, nội dung, `ComplaintImageBox`, `ComplaintRepliesSection` hiển thị kết quả & phản hồi từ Admin) + **`PaginationBar`** đồng bộ Admin (không có nút BTC phản hồi).

> **Cổng hoàn thành Pha 3 (Dừng & Báo cáo):** Chỉ triển khai Organizer Frontend (`/organizer/complaints`); kiểm tra `npm run lint`, `npx tsc --noEmit` và tích hợp API `GET /organizer/complaints` (lọc `eventId`, `tierId`, `handlingStatus`) rồi dừng chờ lệnh sang Pha 4.

---

## Pha 4 — Frontend: Admin Workspace (`/admin/complaints` — `DataTable`)

- Cập nhật `components/admin/admin-sidebar.tsx`: thêm mục `Khiếu nại` (`/admin/complaints`).
- Tạo `app/admin/complaints/page.tsx` (`<RoleGuard allowedRoles={['ADMIN']}>`, bọc `<Suspense fallback={<DataTableSkeleton ... />} />`).
- Tạo `components/admin/complaints/admin-complaints-table.tsx`:
  - Dùng đúng `DataTable`, `DataTableToolbar`, `DataTableColumnHeader`, `useServerTableFetch`, `getDataTableActionsColumn` giống `components/admin/users/admin-users-table.tsx` (tích hợp phân trang server, sort, lọc cột `status`, `search`).
  - Các cột: `#id`, `Sự kiện` (kèm tên BTC), `Người khiếu nại` (tên + email), `Khiếu nại` (tiêu đề + hạng ghế), `Trạng thái` (`Chờ xử lý` / `Đã xác nhận xử lý` / `Đã xử lý`), `Phương án` (vd *Hoàn tiền* / *Bù vé*...), `Ngày gửi`, `Thao tác`.
- Tạo `components/admin/complaints/admin-handle-complaint-dialog.tsx`:
  - Xem đầy đủ nội dung khiếu nại, **1 ảnh minh chứng** phóng to, phản hồi của BTC (nếu có).
  - Cho Admin thao tác: chọn trạng thái (`PROCESSING` *Xác nhận sẽ xử lý* hoặc `RESOLVED` *Đã xử lý*), chọn phương án xử lý (`Hoàn tiền`, `Đền bù / Hỗ trợ vé`, `Giải thích / Xin lỗi`, `Từ chối`), và nhập nội dung phản hồi gửi lại khách hàng (`adminReply`).

> **Cổng hoàn thành Pha 4 (Dừng & Báo cáo):** Chỉ triển khai Admin Frontend (`/admin/complaints` dùng `DataTable`); kiểm tra `npm run lint`, `npx tsc --noEmit` và tích hợp API `GET /admin/complaints` + `PATCH /admin/complaints/:id/handle` rồi dừng chờ lệnh sang Pha 5.

---

## Pha 5 — Kiểm thử End-to-End (E2E) & Nghiệm thu

1. **Kiểm tra bảng & Dữ liệu Migration:**
   - Xác nhận cả 2 migration (`InitCoreSchema` và `CreateComplaintsTables`) đã chạy sạch trên DB dev (`SHOW TABLES` có `event_complaints`, `complaint_ticket_tiers` và `migrations`, giữ nguyên `event_reviews`).
2. Cập nhật dữ liệu test (nếu cần) cho `org2@gmail.com` có vé `USED` để kiểm chứng đủ 3 luồng:
   - Customer lọc danh mục trên `GET /complaints/my/events`, mở `GET /complaints/my/events/:eventId` không popup, gửi/sửa/xóa với 1 ảnh và kiểm tra khóa sửa khi BTC phản hồi hoặc Admin tiếp nhận.
   - Organizer lọc theo sự kiện/`tierId` và phản hồi, có phân trang.
   - Admin xem `DataTable` phân trang, xác nhận xử lý (`PROCESSING`) và chốt phương án hoàn tiền (`RESOLVED`), kiểm chứng Customer thấy kết quả & bị khóa sửa/xóa.
3. Chạy đầy đủ Verification Gate:
   - BE (`f:\betmdt`): `npm run build`, `npm run lint` (`0 warnings`, `0 errors`), `npm test` (pass toàn bộ).
   - FE (`f:\fetmdt`): `npm run lint` (`0 errors`), `npx tsc --noEmit` (exit `0`).
