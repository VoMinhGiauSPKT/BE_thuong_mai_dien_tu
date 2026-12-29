# ACCEPTANCE_CRITERIA.md

> **Mục đích file:** Ràng buộc phạm vi nghiệp vụ, chuẩn Frontend/Backend và **output kỳ vọng cụ thể** cho từng tính năng của `betmdt` (Backend) và `fetmdt` (Frontend).
>
> - [AGENTS.md](./AGENTS.md) quy định **cách viết code kỹ thuật** (NestJS 12 ESM `.js`, Express, `class-validator`, TypeORM, Vitest `vi.fn()`, `oxlint`).
> - `ACCEPTANCE_CRITERIA.md` quy định **tính năng phải làm gì, cấm làm gì, UI/API hoạt động thế nào, và input nào phải trả output nào** để đối chiếu trước khi code, khi viết test và khi nghiệm thu.

---

## Quy tắc sử dụng chung cho mọi task

1. **Chống tự ý mở rộng phạm vi (Anti-Scope-Creep):** Chỉ triển khai các màn hình, endpoint, cột DB nằm trong mục **Trong phạm vi (In Scope)**. Không tự thêm tính năng nằm trong mục **Không làm (Non-Goals)**.
2. **Mọi tiêu chí đều phải kiểm chứng được:** Mỗi `AC-*` bên dưới tương ứng trực tiếp với ít nhất 1 test case (Vitest unit/E2E) hoặc kiểm tra trực tiếp trên DB/UI.
3. **Mọi message lỗi, nhãn UI & thông báo DTO:** viết bằng **tiếng Việt** thống nhất, trả đúng HTTP status code chuẩn REST (`400`, `401`, `403`, `404`, `409`).
4. **Mọi danh sách ở cả 3 phía đều phải có phân trang:** Bắt buộc hỗ trợ phân trang server (`page`, `perPage`, trả `meta: { total, page, perPage, pageCount }`) trên API và hiển thị điều hướng phân trang tương ứng trên FE.

---

## Phần A — Tiêu chí nền tảng áp dụng cho mọi module mới

### 1. Ràng buộc Backend (`f:\betmdt`)
- **Tách package/module riêng:** Mỗi nghiệp vụ mới nằm trong `src/<domain>/` (`entities/`, `dto/`, `enums/`, `*.constants.ts`, `*.serializer.ts`, `*.controller.ts`, `*.service.ts`, `*.module.ts`, `*.service.spec.ts`).
- **Tái sử dụng helper chung:** Dùng lại `PaginationQueryDto`, `paginateQuery`, `toLikePattern`, `isDuplicateEntryError`, `transform.util.js`, `validation.constants.js` trong `src/common/`. Không tự viết lại regex, phân trang hoặc logic xử lý chuỗi trùng lặp.
- **Xác thực & Phân quyền:**
  - Mặc định mọi endpoint đều đi qua `JwtAuthGuard` + `RolesGuard`; chỉ dùng `@Public()` khi nghiệp vụ yêu cầu công khai.
  - Mọi thao tác đọc/sửa/xóa tài nguyên riêng tư đều phải kiểm tra **ownership** (`userId === currentUser.sub` hoặc `organizerId === currentUser.sub`) để chống IDOR.
  - Không trả về trường nhạy cảm (`passwordHash`, `refreshTokenHash`, hoặc email/SĐT người mua nếu vai trò không được phép).
  - Không tự ý bật `synchronize: true` để tạo/sửa/xóa bảng ngầm hoặc `DROP TABLE` dữ liệu cũ trên DB; mọi thay đổi schema phải tạo **migration idempotent (`CREATE TABLE IF NOT EXISTS` / `migrations` array)** và bật `migrationsRun` qua biến `DB_MIGRATIONS_RUN=true` để thành viên trong nhóm chỉ cần `git pull` và khởi động server là tự đồng bộ cấu trúc an toàn (chỉ tắt trên production bằng `DB_MIGRATIONS_RUN=false` nếu chạy qua CI/CD riêng).
- **Quản lý cấu hình & Bí mật:** Không hardcode secret hoặc đẩy `.env` lên Git; mọi biến môi trường mới chỉ thêm giá trị mẫu vào `.env.example`.

### 2. Ràng buộc Frontend (`f:\fetmdt`)
- **Stack & UI Components (`@base-ui/react` + `shadcn` + Tailwind v4):**
  - Không cài thêm thư viện ngoài khi bộ UI có sẵn (`shadcn`, `lucide-react`, `sonner`, `recharts`, `zod`) đã đáp ứng được.
  - Tuân thủ API của `@base-ui/react` đang dùng trong repo (ví dụ: dùng prop `render={<Link href="..." />}` trên `SidebarMenuButton` / `SidebarMenuSubButton` / `DialogPrimitive.Close`; với `Select` luôn truyền explicit `<SelectValue>{selectedLabel}</SelectValue>` và xử lý `(val) => ... (val ?? 'ALL')`).
  - Dùng `import { cn } from 'cn'` đúng chuẩn `package.json` của `fetmdt`.
- **Cấu trúc thư mục & Tách lớp dữ liệu:**
  - Định nghĩa type trong `types/<domain>.ts`, tách riêng API call vào `services/<domain>.service.ts`.
  - Mọi API call bắt buộc đi qua `apiFetch` (`lib/api.ts`) và `buildQueryString` (`lib/query-string.ts`) — **cấm dùng `fetch()` trực tiếp** để đảm bảo gắn `Bearer` token, `credentials: 'include'` và tự động refresh token khi `401`.
  - Giao diện theo workspace đặt đúng vị trí: `app/(main)/profile/<domain>/...` (`components/profile/<domain>/`), `app/organizer/<domain>/...` (`components/organizer/<domain>/`), `app/admin/<domain>/...` (`components/admin/<domain>/`). Thành phần dùng chéo từ 2 màn hình trở lên bắt buộc tách vào `components/shared/`.
  - Mỗi `page.tsx` phải bọc `<RoleGuard allowedRoles={[...]}>` khớp đúng vai trò của workspace.
- **Tái sử dụng component & helper có sẵn của FE:**
  - Ảnh luôn render qua `FallbackImage` (`components/shared/fallback-image.tsx`), bảng Admin dùng bộ `DataTable` (`components/data-table/*` + `hooks/use-server-table-fetch.ts`), phân trang card dùng `PaginationBar`, tìm kiếm dùng `useDebouncedValue(..., SEARCH_DEBOUNCE_MS)`.
  - Upload ảnh validate trước bằng `validateUploadImageFile` (`lib/upload.ts`); định dạng ngày/tiền dùng `formatDate`, `formatDateTime`, `formatCurrencyVnd` (`lib/format.ts`).
- **Quy tắc React 19, State & Trải nghiệm (UX):**
  - **Không gọi `setState` đồng bộ trong `useEffect`** (`react-hooks/set-state-in-effect`); khi đổi item/route con đang chọn, ưu tiên dùng route/URL param hoặc prop `key` để mount lại state sạch.
  - Mọi `useEffect` fetch dữ liệu phải có cờ cleanup `let ignore = false` để chống race condition khi chuyển tab/trang/item nhanh.
  - Khi bắt lỗi API: bỏ qua `SessionExpiredError` (`if (err instanceof SessionExpiredError) return;`) để không bật trùng toast; các lỗi khác hiện `toast.error`.
  - Khi đổi bất kỳ bộ lọc hoặc từ khóa tìm kiếm nào đều phải **reset `page` về `1`**; khi đổi bộ lọc cha (như `eventId`) phải reset bộ lọc con phụ thuộc (`tierId`) về `'ALL'`.
  - Mọi nút submit/xóa/upload/xác nhận đang chạy phải khóa (`disabled`) và hiện `Loader2` spinner chống bấm đúp.
  - Mọi trang danh sách bắt buộc có đủ **4 trạng thái**: `Loading` (`Skeleton` / `DataTableSkeleton`), `Error` (kèm nút *Thử lại*), `Empty State` (phân biệt chưa có dữ liệu vs lọc không khớp), và `Success/Error Toast`.
  - Không làm giao diện thừa chữ, nhồi mô tả dài hoặc lặp lại nhãn đã hiển thị rõ ở tiêu đề/bộ lọc.

### 3. Cổng kiểm tra bắt buộc (Verification Gate)
Một tính năng chỉ được coi là **Đạt (Done)** khi sau lần chỉnh sửa cuối cùng đều chạy pass:
- **Backend (`f:\betmdt`):**
  - `npm run build` (`nest build`) → exit `0`
  - `npm run lint` (`oxlint --type-aware src/ test/`) → `0 warnings`, `0 errors`
  - `npm test` (`vitest run`) → tất cả test pass, không skip assertion
- **Frontend (`f:\fetmdt`):**
  - `npm run lint` (`eslint`) → `0 errors` (không tạo cảnh báo mới trên file sửa/thêm)
  - `npx tsc --noEmit` → exit `0`
  - Khi build ở môi trường có mạng: `npm run build` (`next build`) → exit `0`
- **Database:** Mọi thay đổi schema đi qua migration tường minh, tự đồng bộ an toàn qua `migrationsRun` trên dev và đồng bộ sạch trên MySQL (`utf8mb4`), giữ nguyên bảng cũ cho tới khi có yêu cầu dọn dẹp riêng, không làm lỗi dữ liệu hiện hữu.

---

## Phần B — Đặc tả nghiệp vụ: Hệ thống Khiếu nại Sau Sự kiện (Customer ↔ Admin)

> **Bản chất nghiệp vụ:** Đây là hệ thống **Khiếu nại (Complaints)** đi thẳng **1 kênh duy nhất giữa Khách hàng và Quản trị viên (Customer ↔ Admin)**:
> - **Customer** gửi khiếu nại trực tiếp tới Quản trị viên cho các sự kiện đã check-in (`USED`), theo dõi trạng thái xử lý (`PENDING` → `PROCESSING` → `RESOLVED`) và xem phản hồi của Quản trị viên ngay trên giao diện.
> - **Admin** tiếp nhận, xử lý và chốt kết quả phản hồi cho Customer.
> - **Nhà tổ chức (Organizer)** không tham gia hệ thống khiếu nại (không có menu/màn hình khiếu nại, không nhìn thấy và không phản hồi khiếu nại).
>
> Kế hoạch triển khai chi tiết từng bước nằm tại [IMPLEMENTATION_WORKFLOW.md](./IMPLEMENTATION_WORKFLOW.md).

### 1. Phạm vi & Điều cấm (Scope & Non-Goals)

| Phía | Trong phạm vi (In Scope) | Không làm (Non-Goals / Cấm làm) |
| :--- | :--- | :--- |
| **Customer** (`/profile/complaints` & `/profile/complaints/[eventId]`) | Xem danh sách sự kiện có vé `USED` kèm trạng thái gửi khiếu nại qua `GET /complaints/my/events` trên bảng `DataTable` đồng bộ Admin (lọc theo **danh mục sự kiện `categoryId`**, tìm kiếm, **phân trang server `DataTablePagination`**); bấm vào từng sự kiện (`GET /complaints/my/events/:eventId`) để mở màn hình khiếu nại ngay **phần bên phải màn hình** (gửi/xem/sửa/xóa: tiêu đề + nội dung + tích chọn hạng vé + tối đa **1 ảnh**); sửa/xóa khi `PENDING`; xem phản hồi từ Quản trị viên (`adminReply`) | **Không** chia 2 tab BTC/Admin; **không** dùng hệ thống chấm sao (`1★..5★`); **không** dùng popup `Dialog` để viết/xem form khiếu nại; **không** hiển thị công khai trên `/events/[slug]`; **không** có endpoint `@Public()` |
| **Organizer** | Không có phạm vi trong hệ thống khiếu nại | **Không** có mục menu *Khiếu nại* trên `OrganizerSidebar`; **không** có màn hình `/organizer/complaints`; **không** có endpoint `/organizer/complaints*`; **không** xem hay phản hồi bất kỳ khiếu nại nào |
| **Admin** (`/admin/complaints` & `/admin/complaints/[id]`) | Xem bảng danh sách khiếu nại dùng `DataTable` chuẩn như **Quản lý Người dùng (`/admin/users`)** (**có phân trang server**); bảng ngoài hiển thị gọn (`#id`, Tên sự kiện, Tên người khiếu nại, Trạng thái, Ngày gửi, Thao tác); bấm vào chi tiết mới xem đầy đủ tiêu đề, nội dung, ảnh minh chứng, thông tin BTC & email/SĐT khách hàng; quản lý & chuyển trạng thái xử lý (`PENDING` → `PROCESSING` 1 lần khi tiếp nhận, hoặc chốt thẳng `PENDING`/`PROCESSING` → `RESOLVED` ngay trong chi tiết hoặc màn hình chốt) kèm **Phản hồi từ Admin (`adminReply`)** | **Không** cho phép chỉnh sửa lại đơn khiếu nại đã hoàn thành (`RESOLVED`); **không** sửa tiêu đề/nội dung khiếu nại gốc của người dùng; **không** dùng chọn phương án xử lý (`resolutionType`); **không** hiển thị sao hay đánh giá công khai |

---

### 2. Quy tắc nghiệp vụ & Điều kiện biên (Business Rules)

1. **Điều kiện được phép gửi khiếu nại (đối chiếu 3 bảng `events` – `orders` – `tickets`):**
   - Tồn tại ít nhất 1 vé trong `tickets` thỏa `userId = currentUser.sub` và `status = TicketStatus.USED`.
   - Sự kiện phải có `status IN ('PUBLISHED', 'COMPLETED')`.
   - Chặn tự khiếu nại: `event.organizerId !== currentUser.sub`.
2. **Mỗi tài khoản tối đa 1 khiếu nại trên 1 sự kiện:**
   - Ràng buộc DB `UNIQUE(user_id, event_id)` trên bảng `event_complaints` (package `src/complaints/`).
   - Mỗi sự kiện đã check-in (`USED`) hiển thị thành **1 dòng** ở bảng danh sách `/profile/complaints`.
3. **Mapping hạng vé (`TicketTier`) & Snapshot dữ liệu khi đổi tên/xóa:**
   - **Đồng nhất UI cho cả 1 hạng vé lẫn ≥ 2 hạng vé:** Dù sự kiện chỉ có 1 loại vé `USED` hay nhiều loại vé `USED` (ví dụ `5KM Fun Run`, `10KM Glow`), form đều hiển thị checkbox chọn hạng vé giống nhau để người dùng chủ động tích chọn, bắt buộc phải tích ít nhất 1 hạng vé (`selectedTierIds`, từ `1..N`) trong tập vé `USED` của chính mình ở sự kiện đó. Mọi `tierId` không thuộc vé `USED` của `(userId, eventId)` hoặc gửi mảng rỗng đều bị từ chối (`400 Bad Request`).
   - **Cách lưu ID + Snapshot (chuẩn giống `order_items`):** Tạo bảng trung gian **`complaint_ticket_tiers`** gồm `(id, complaint_id [FK CASCADE], ticket_tier_id [FK SET NULL, nullable], tier_name_snapshot [varchar(100)])` với `UNIQUE(complaint_id, ticket_tier_id)`. Khi gửi hoặc sửa khiếu nại, hệ thống lưu đồng thời `ticketTierId` và bản sao `tierNameSnapshot` tại thời điểm đó:
     - Đảm bảo lọc/đối chiếu theo `tierId` ở DB chính xác bằng FK/JOIN, form sửa ở FE pre-select đúng theo `ticketTierId`.
     - Nếu về sau hạng vé bị đổi tên (`updateTicketTier`) hoặc xóa (`ticket_tier_id` về `NULL`), dữ liệu lịch sử của khiếu nại vẫn giữ nguyên `tier_name_snapshot` ban đầu không bị sai lệch hay mất tên.
4. **Dữ liệu khiếu nại (bỏ hoàn toàn sao, giới hạn tối đa 1 ảnh):**
   - `title`: chuỗi bắt buộc, trim khoảng trắng, độ dài `2..150` ký tự.
   - `content`: chuỗi bắt buộc (mô tả chi tiết vấn đề), trim khoảng trắng, độ dài `10..2000` ký tự.
   - `imageUrl`: **tối đa 1 ảnh minh chứng** (`string | null`), validate URL hợp lệ qua `IMAGE_URL_REGEX` và `MAX_IMAGE_URL_LENGTH`; upload qua `POST /complaints/upload-image` lưu vào Cloudinary folder `eventhub/complaints` (tối đa `5MB`, `JPG/PNG/WEBP/GIF`). Truyền `imageUrl: null` khi sửa sẽ gỡ ảnh cũ.
5. **Quyền xử lý tập trung tại Admin (`Customer ↔ Admin`):**
   - Chỉ **Admin** xem và xử lý khiếu nại (`PENDING` → `PROCESSING` 1 lần khi tiếp nhận, hoặc chốt thẳng `PENDING`/`PROCESSING` → `RESOLVED` kèm `adminReply`). Một khi đã `RESOLVED` thì bất biến (cả Admin lẫn Customer không chỉnh sửa/xóa được nữa).
   - **Phía Customer:** khiếu nại được theo dõi, sửa/xóa khi `PENDING`, tự động khóa chỉnh sửa/xóa khi `status !== PENDING`, và hiển thị nội dung phản hồi từ Quản trị viên (`adminReply`).
   - **Lưu vết xử lý trên DB:** `handledBy` (ID Admin xử lý), `handledAt`, `intakeReply`, `intakeRepliedAt`, `adminReply`, `adminRepliedAt`.
6. **Phân trang bắt buộc ở cả Customer & Admin:**
   - Cả `GET /complaints/my/events` và `GET /admin/complaints` đều nhận `page`, `perPage` (giới hạn `1..100` theo `PaginationQueryDto`) và trả `meta: { total, page, perPage, pageCount }`.

---

### 3. Bảng Test Case & Output kỳ vọng (Contract)

#### Nhóm 1 — Customer (`MyComplaintsController` & `/profile/complaints`)

| Mã AC | Kịch bản (Given / When) | Output kỳ vọng (HTTP Status, JSON, DB & UI) |
| :--- | :--- | :--- |
| **AC-CUS-01** | Khách chưa đăng nhập gọi bất kỳ endpoint `/complaints/*` nào | `401 Unauthorized` |
| **AC-CUS-02** | User gọi `GET /complaints/my/events?page=1&perPage=10&categoryId=2&search=...` | `200 OK`; trả `data` + `meta` phân trang đúng theo danh mục sự kiện `categoryId=2`, chỉ gồm các sự kiện user có vé `USED` và `event.organizerId !== userId`; mỗi item kèm `usedTiers`, `hasComplaint`, `complaint`; gọi `GET /complaints/my/events/:eventId` trả chi tiết tương ứng của sự kiện đó |
| **AC-CUS-03** | User là Organizer có vé `USED` thuộc sự kiện do chính mình tổ chức (`event.organizerId === userId`) | Sự kiện đó **không xuất hiện** trong `GET /complaints/my/events`; gọi `GET /complaints/my/events/:eventId` hoặc `POST /complaints` trả `403 Forbidden` (*"Nhà tổ chức không thể tự khiếu nại sự kiện của chính mình"*) |
| **AC-CUS-04** | User chỉ có vé `VALID` hoặc `CANCELLED` (chưa `USED`) gọi `GET /complaints/my/events/:eventId` hoặc `POST /complaints` | `403 Forbidden` (*"Bạn cần có vé đã check-in (USED) tại sự kiện này mới có thể gửi khiếu nại"*) |
| **AC-CUS-05** | User mua 2 hạng vé `USED` (`101`, `102`), gửi `POST /complaints` kèm `eventId`, `selectedTierIds`, `title`, `content`, `imageUrl` | `201 Created`; `status = "PENDING"`, lưu snapshot hạng vé vào `complaint_ticket_tiers`; truyền thừa field lạ bị `ValidationPipe` chặn `400 Bad Request` |
| **AC-CUS-06** | User gửi `POST /complaints` với `selectedTierIds` chứa ID hạng vé chưa `USED` hoặc của sự kiện khác | `400 Bad Request` (*"Hạng vé được chọn không hợp lệ hoặc chưa được check-in cho sự kiện này"*) |
| **AC-CUS-07** | User gửi `POST /complaints` lần 2 cho cùng `eventId` đã gửi trước đó | `409 Conflict` (*"Bạn đã gửi khiếu nại cho sự kiện này rồi"*) |
| **AC-CUS-08** | User gửi `PATCH /complaints/:id` với `{ imageUrl: null, title, content }` khi `status === "PENDING"` | `200 OK`; cập nhật nội dung, snapshot hạng vé (nếu đổi `selectedTierIds`) và xóa sạch ảnh cũ (`imageUrl = null`) |
| **AC-CUS-09** | User sửa hoặc xóa (`PATCH`/`DELETE /complaints/:id`) khi `status === "PROCESSING" | "RESOLVED"`, hoặc bài của người khác | `403 Forbidden` (khóa chỉnh sửa/xóa khi đã được tiếp nhận/phản hồi xử lý và chống IDOR) |
| **AC-CUS-10** | User xóa khiếu nại của mình khi `status === "PENDING"` (`DELETE /complaints/:id`) | `200 OK`; bản ghi bị xóa khỏi `event_complaints` (cascade xóa `complaint_ticket_tiers`), sự kiện quay về trạng thái chưa gửi khiếu nại |

#### Nhóm 2 — Admin (`AdminComplaintsController` & `/admin/complaints`)

| Mã AC | Kịch bản (Given / When) | Output kỳ vọng (HTTP Status, JSON, DB & UI) |
| :--- | :--- | :--- |
| **AC-ADM-01** | Tài khoản không phải `ADMIN` (bao gồm `ORGANIZER`, `CUSTOMER`, `STAFF`) gọi endpoint `/admin/complaints*` | `403 Forbidden` (`RolesGuard`) |
| **AC-ADM-02** | Bất kỳ tài khoản nào gọi endpoint cũ `/organizer/complaints*` | `404 Not Found` (đã loại bỏ hoàn toàn controller & route phía Organizer) |
| **AC-ADM-03** | `ADMIN` gọi `GET /admin/complaints` hoặc `GET /admin/complaints/:id` | `200 OK`; `GET /admin/complaints` trả KPI (`totalComplaints`, `pendingCount`, `processingCount`, `resolvedCount`) + `data` + `meta` phân trang server; `GET /admin/complaints/:id` trả chi tiết đầy đủ thông tin khách hàng, sự kiện & BTC |
| **AC-ADM-04** | `ADMIN` bấm **Xác nhận sẽ xử lý** (`PATCH /admin/complaints/:id/handle` với `{ status: "PROCESSING", adminReply? }`) | `200 OK` (chỉ được thực hiện 1 lần từ `PENDING`); DB cập nhật `status = 'PROCESSING'`, `intake_reply`, `handled_by = adminId`, `handled_at = NOW()`; khóa sửa/xóa bên Customer |
| **AC-ADM-05** | `ADMIN` chốt xử lý trực tiếp từ `PENDING` hoặc từ `PROCESSING` (`PATCH /admin/complaints/:id/handle` với `{ status: "RESOLVED", adminReply: "..." }`) | `200 OK`; DB lưu `status = 'RESOLVED'`, giữ nguyên `intake_reply`, cập nhật `admin_reply`, `admin_replied_at`, `handled_by`, `handled_at`; bên Customer thấy ngay nội dung phản hồi của Admin và khóa chỉnh sửa/xóa |
| **AC-ADM-06** | `ADMIN` chốt `status: "RESOLVED"` nhưng bỏ trống `adminReply` hoặc cố cập nhật đơn đã `RESOLVED` | `400 Bad Request` |

---

### 4. Hợp đồng UI/UX chi tiết cho hệ thống Khiếu nại (`f:\fetmdt`)

| Mã AC-FE | Màn hình / Thành phần | Yêu cầu bắt buộc & Output giao diện kỳ vọng |
| :--- | :--- | :--- |
| **AC-FE-01** | **Sidebar Cá nhân, Breadcrumb & Bảng Khiếu nại đồng bộ Admin** | `ProfileSidebar` có mục `Khiếu nại` (`/profile/complaints`) gọn sạch, không nhồi bộ lọc hay danh sách con thừa vào sidebar. Trang `/profile/complaints` dùng đúng bộ **`DataTable` + `DataTableToolbar` + `DataTablePagination` (`useServerTableFetch`)** đồng bộ với trang Admin, hỗ trợ lọc theo **Danh mục sự kiện (`categoryId`)**, tìm kiếm, chọn số dòng/trang và phân trang đầy đủ trong trang. Breadcrumb trên `ProfileHeader` hiển thị rõ **`Tài khoản > Khiếu nại > <Tên sự kiện>`**. |
| **AC-FE-02** | **Vùng phải màn hình Cá nhân (trực tiếp, không Popup, không chia tab BTC)** | Khi chọn 1 sự kiện từ bảng danh sách (`/profile/complaints/[eventId]`), toàn bộ workspace hiển thị **trực tiếp chiếm vùng bên phải màn hình (`SidebarInset`)** — **cấm dùng modal `Dialog`**. Form khiếu nại gửi thẳng cho Quản trị viên gồm: cụm checkbox chọn hạng vé đồng nhất cho cả 1 hoặc nhiều hạng `USED` (tự tích sẵn, bắt buộc giữ ít nhất 1), ô Tiêu đề, ô Nội dung, ô **upload tối đa 1 ảnh** (preview + nút X xóa + click phóng to), nút Gửi / Lưu / Xóa (ẩn/khóa khi `status !== "PENDING"` kèm cảnh báo đỏ ở đầu). Phía dưới hiển thị khối phản hồi từ Quản trị viên (`adminReply`). Không hiển thị sao, không có tab BTC. |
| **AC-FE-03** | **Sidebar Organizer không chứa Khiếu nại** | `OrganizerSidebar` chỉ còn các mục vận hành của Nhà tổ chức (`Doanh thu`, `Sự kiện`, `Voucher`, `Nhân viên`); không có mục `Khiếu nại` và không tồn tại route `/organizer/complaints`. |
| **AC-FE-04** | **Sidebar Admin, KPI, `/admin/complaints` & `/admin/complaints/[id]`** | `AdminSidebar` có mục `Khiếu nại` (`/admin/complaints`), bọc `<RoleGuard allowedRoles={['ADMIN']}>`, Breadcrumb hiển thị **`Quản trị hệ thống > Khiếu nại > #<id> · <Tiêu đề>`**. Phía trên bảng hiển thị 4 thẻ thống kê KPI (`Tổng khiếu nại`, `Chờ xử lý`, `Đang xử lý`, `Hoàn thành xử lý`). Bảng ngoài hiển thị gọn (`#id`, Tên sự kiện, Tên người khiếu nại, Trạng thái, Ngày gửi, Thao tác — không hiện tiêu đề khiếu nại, địa điểm/BTC hay email khách hàng ở bảng ngoài). Bấm chi tiết hoặc chốt xử lý điều hướng trực tiếp sang `/admin/complaints/[id]`: có thể **chốt xử lý ngay trong `Xem chi tiết & Xử lý`** khi đơn đơn giản hoặc mở `Chốt kết quả xử lý`; một khi đơn đã `RESOLVED` thì khóa chỉnh sửa hoàn toàn. |

---

## Phần C — Đặc tả nghiệp vụ: Hotline hỗ trợ Nhà tổ chức trên Vé, QR Check-in & Chi tiết Sự kiện

### 1. Phạm vi & Điều cấm (Scope & Non-Goals)
- **Trong phạm vi (In Scope):**
  - Thêm cột `events.hotline` (`varchar(20) NULL`) qua migration idempotent `1798800000000-AddEventHotlineColumn`.
  - Organizer có thể nhập/sửa không bắt buộc **Hotline hỗ trợ sự kiện** khi tạo/chỉnh sửa sự kiện (`/organizer/events/new`, `/organizer/events/[id]/edit`); Organizer & Admin xem được hotline này ở chi tiết sự kiện nội bộ.
  - `GET /tickets/my-tickets` và `GET /events/:slug` trả về `supportHotline` theo quy tắc ưu tiên `event.hotline?.trim() || event.organizer?.phone?.trim() || null` (không trả `organizer.email`, `organizer.fullName` hay `organizer.phone` riêng lẻ ra public/khách mua vé).
  - Trang chi tiết vé `/profile/tickets/[eventId]` hiển thị **Hotline hỗ trợ BTC** (bấm gọi `tel:`) nổi bật ở phần đầu thông tin sự kiện khi `supportHotline` có giá trị (không nhồi hotline vào modal **`Mở QR`**).
  - Tab **Mô tả** của trang chi tiết sự kiện (`/events/[slug]`) hiển thị gọn 1 dòng **Hotline hỗ trợ** phía trên bản đồ địa điểm khi `supportHotline` có giá trị.
- **Không làm (Non-Goals / Cấm làm):**
  - **Không** trả `hotline`, `supportHotline` hay `organizer.phone` trên API/thẻ danh sách công khai `GET /events` hoặc trang Khiếu nại (`/profile/complaints*`).
  - **Không** bắt buộc Organizer phải nhập hotline sự kiện (trường tùy chọn, bỏ trống sẽ fallback về `organizer.phone` nếu có).

### 2. Ràng buộc & Output kỳ vọng
- `hotline` (nếu gửi khác `null`) sau khi trim phải dài tối đa `20` ký tự, khớp định dạng số điện thoại/hotline (`0-9`, `+`, `-`, khoảng trắng, dấu ngoặc, tối thiểu `6` chữ số); gửi giá trị sai trả `400 Bad Request`.
- Khi `event.hotline` có giá trị → `supportHotline` bằng `event.hotline`; khi `event.hotline` trống/null → `supportHotline` fallback về `organizer.phone`; khi cả hai đều trống → `supportHotline` là `null` và UI vé/QR không hiện khối trống thừa.
