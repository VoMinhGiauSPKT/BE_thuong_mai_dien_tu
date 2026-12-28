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

## Phần B — Đặc tả nghiệp vụ: Hệ thống Khiếu nại Sau Sự kiện (3 bên)

> **Bản chất nghiệp vụ:** Đây là hệ thống **Khiếu nại (Complaints)** gồm **2 kênh tách biệt hoàn toàn**:
> 1. **Kênh Nhà tổ chức (`target = ORGANIZER`)**: Các khiếu nại trực tiếp về tổ chức sự kiện tại chỗ (ví dụ: ghế hư, chỗ ngồi bốc mùi, vệ sinh, nước uống...). Chỉ **Nhà tổ chức (Organizer)** của sự kiện đó thấy và phản hồi trực tiếp (`Chờ xử lý` → `Đã xử lý`); **Admin không thấy** kênh này.
> 2. **Kênh Quản trị viên (`target = ADMIN`)**: Các khiếu nại gửi riêng cho **Quản trị viên (Admin)** để Admin tiếp nhận & xử lý như hiện tại (`PENDING` → `PROCESSING` → `RESOLVED`); **Organizer không thấy** kênh này.
>
> Hai bên (`ORGANIZER` và `ADMIN`) **không thấy khiếu nại của bên kia**. Với mỗi sự kiện đã check-in (`USED`), Customer có thể gửi độc lập tối đa 1 khiếu nại cho `ORGANIZER` và 1 khiếu nại cho `ADMIN`.
>
> Kế hoạch triển khai chi tiết từng bước nằm tại [IMPLEMENTATION_WORKFLOW.md](./IMPLEMENTATION_WORKFLOW.md).

### 1. Phạm vi & Điều cấm (Scope & Non-Goals)

| Phía | Trong phạm vi (In Scope) | Không làm (Non-Goals / Cấm làm) |
| :--- | :--- | :--- |
| **Customer** (`/profile/complaints` & `/profile/complaints/[eventId]`) | Xem danh sách sự kiện có vé `USED` kèm trạng thái gửi khiếu nại của **cả 2 bên (Nhà tổ chức & Quản trị viên)** qua `GET /complaints/my/events` trên bảng `DataTable` đồng bộ Admin (lọc theo **danh mục sự kiện `categoryId`**, tìm kiếm, **phân trang server `DataTablePagination`**); bấm vào từng sự kiện (`GET /complaints/my/events/:eventId`) có **2 tab riêng (`Khiếu nại Nhà tổ chức` / `Khiếu nại Quản trị viên`)** ngay **phần bên phải màn hình** để gửi/xem/sửa/xóa độc lập (tiêu đề + nội dung + tích chọn hạng vé + tối đa **1 ảnh**); sửa/xóa khi `PENDING`; xem phản hồi riêng từ Nhà tổ chức hoặc Quản trị viên | **Không** dùng hệ thống chấm sao (`1★..5★`); **không** dùng popup `Dialog` để viết/xem form khiếu nại; **không** hiển thị công khai trên `/events/[slug]`; **không** có endpoint `@Public()` |
| **Organizer** (`/organizer/complaints`) | Chỉ xem & phản hồi các khiếu nại gửi riêng cho mình (**`target = ORGANIZER`**, **có phân trang**); lọc theo tìm kiếm, danh mục sự kiện (`categoryId`), trạng thái **2 mức** (`Tất cả / Chờ xử lý / Đã xử lý`); bấm phản hồi mở **form inline ngay trên thẻ** (`PATCH /organizer/complaints/:id/reply`) để gửi câu trả lời & chốt `RESOLVED` (khóa chỉnh sửa cả BTC lẫn Khách sau khi chốt) | **Không** thấy bất kỳ khiếu nại nào thuộc kênh `ADMIN`; **không** dùng popup `Dialog` để phản hồi; **không** chỉnh sửa lại sau khi đã gửi phản hồi `RESOLVED`; **không** lọc theo từng sự kiện hay hạng ghế riêng lẻ; **không** xem khiếu nại của Organizer khác; **không** hiển thị sao |
| **Admin** (`/admin/complaints`) | Xem bảng danh sách khiếu nại thuộc kênh **`target = ADMIN`** dùng `DataTable` chuẩn như **Quản lý Người dùng (`/admin/users`)** (**có phân trang server**); bảng ngoài hiển thị gọn (`#id`, Tên sự kiện, Tên người khiếu nại, Trạng thái, Ngày gửi); bấm vào chi tiết mới xem đầy đủ tiêu đề, nội dung, ảnh minh chứng, thông tin BTC & email/SĐT khách hàng; quản lý & chuyển trạng thái xử lý (`PENDING` → `PROCESSING` 1 lần khi tiếp nhận, hoặc chốt thẳng `PENDING`/`PROCESSING` → `RESOLVED` ngay trong chi tiết hoặc màn hình chốt) kèm **Phản hồi từ Admin (`adminReply`)** | **Không** thấy hoặc can thiệp bất kỳ khiếu nại nào thuộc kênh `ORGANIZER`; **không** cho phép chỉnh sửa lại đơn khiếu nại đã hoàn thành (`RESOLVED`); **không** sửa tiêu đề/nội dung khiếu nại gốc của người dùng; **không** dùng chọn phương án xử lý (`resolutionType`); **không** hiển thị sao hay đánh giá công khai |

---

### 2. Quy tắc nghiệp vụ & Điều kiện biên (Business Rules)

1. **Điều kiện được phép gửi khiếu nại (đối chiếu 3 bảng `events` – `orders` – `tickets`):**
   - Tồn tại ít nhất 1 vé trong `tickets` thỏa `userId = currentUser.sub` và `status = TicketStatus.USED`.
   - Sự kiện phải có `status IN ('PUBLISHED', 'COMPLETED')`.
   - Chặn tự khiếu nại: `event.organizerId !== currentUser.sub`.
2. **Mỗi tài khoản tối đa 1 khiếu nại cho mỗi kênh trên 1 sự kiện:**
   - Ràng buộc DB `UNIQUE(user_id, event_id, target)` (`target IN ('ORGANIZER', 'ADMIN')`) trên bảng `event_complaints` (package `src/complaints/`).
   - Cùng 1 sự kiện đã check-in (`USED`), user có thể gửi tối đa **1 khiếu nại tới Nhà tổ chức (`ORGANIZER`)** và **1 khiếu nại tới Quản trị viên (`ADMIN`)** độc lập; mỗi sự kiện vẫn hiển thị thành **1 mục** ở bảng danh sách `/profile/complaints`.
3. **Mapping hạng vé (`TicketTier`) & Snapshot dữ liệu khi đổi tên/xóa:**
   - **Đồng nhất UI cho cả 1 hạng vé lẫn ≥ 2 hạng vé:** Dù sự kiện chỉ có 1 loại vé `USED` hay nhiều loại vé `USED` (ví dụ `5KM Fun Run`, `10KM Glow`), form đều hiển thị checkbox chọn hạng vé giống nhau để người dùng chủ động tích chọn, bắt buộc phải tích ít nhất 1 hạng vé (`selectedTierIds`, từ `1..N`) trong tập vé `USED` của chính mình ở sự kiện đó. Mọi `tierId` không thuộc vé `USED` của `(userId, eventId)` hoặc gửi mảng rỗng đều bị từ chối (`400 Bad Request`).
   - **Cách lưu ID + Snapshot (chuẩn giống `order_items`):** Tạo bảng trung gian **`complaint_ticket_tiers`** gồm `(id, complaint_id [FK CASCADE], ticket_tier_id [FK SET NULL, nullable], tier_name_snapshot [varchar(100)])` với `UNIQUE(complaint_id, ticket_tier_id)`. Khi gửi hoặc sửa khiếu nại, hệ thống lưu đồng thời `ticketTierId` và bản sao `tierNameSnapshot` tại thời điểm đó:
     - Đảm bảo lọc theo `tierId` ở DB chính xác bằng FK/JOIN, form sửa ở FE pre-select đúng theo `ticketTierId`.
     - Nếu về sau hạng vé bị đổi tên (`updateTicketTier`) hoặc xóa (`ticket_tier_id` về `NULL`), dữ liệu lịch sử của khiếu nại vẫn giữ nguyên `tier_name_snapshot` ban đầu không bị sai lệch hay mất tên.
4. **Dữ liệu khiếu nại (bỏ hoàn toàn sao, giới hạn tối đa 1 ảnh):**
   - `title`: chuỗi bắt buộc, trim khoảng trắng, độ dài `2..150` ký tự.
   - `content`: chuỗi bắt buộc (mô tả chi tiết vấn đề), trim khoảng trắng, độ dài `10..2000` ký tự.
   - `imageUrl`: **tối đa 1 ảnh minh chứng** (`string | null`), validate URL hợp lệ qua `IMAGE_URL_REGEX` và `MAX_IMAGE_URL_LENGTH`; upload qua `POST /complaints/upload-image` lưu vào Cloudinary folder `eventhub/complaints` (tối đa `5MB`, `JPG/PNG/WEBP/GIF`). Truyền `imageUrl: null` khi sửa sẽ gỡ ảnh cũ.
5. **Phân tách quyền xử lý hoàn toàn giữa Organizer & Admin (`target = ORGANIZER | ADMIN`):**
   - **Kênh Nhà tổ chức (`target = ORGANIZER`):** Organizer tự xem các khiếu nại thuộc sự kiện mình tổ chức và gửi phản hồi trực tiếp 1 lần (`PATCH /organizer/complaints/:id/reply`) kèm nội dung `organizerReply` → chuyển thẳng từ `PENDING` sang `RESOLVED`. Một khi đã phản hồi & chốt `RESOLVED`, cả Organizer lẫn Customer đều bị khóa chỉnh sửa/xóa. Admin **không nhìn thấy** các khiếu nại thuộc kênh `ORGANIZER`.
   - **Kênh Quản trị viên (`target = ADMIN`):** Admin chỉ xem & xử lý các khiếu nại gửi cho Quản trị viên (`PENDING` → `PROCESSING` 1 lần khi tiếp nhận, hoặc chốt thẳng `PENDING`/`PROCESSING` → `RESOLVED` kèm `adminReply`). Một khi đã `RESOLVED` thì bất biến. Organizer **không nhìn thấy** các khiếu nại thuộc kênh `ADMIN`.
   - **Phía Customer:** khiếu nại ở tab nào (`ORGANIZER` / `ADMIN`) được theo dõi, sửa/xóa (khi `PENDING`) và khóa chỉnh sửa (`status !== PENDING`) độc lập theo đúng bên tiếp nhận; tab `ORGANIZER` hiển thị phản hồi từ Nhà tổ chức (`organizerReply`), tab `ADMIN` hiển thị phản hồi từ Quản trị viên (`adminReply`).
   - **Lưu vết xử lý trên DB:** `target`, `handledBy` (ID BTC hoặc Admin xử lý), `handledAt`, `organizerReply`, `organizerRepliedAt`, `intakeReply`, `intakeRepliedAt`, `adminReply`, `adminRepliedAt`.
6. **Phân trang bắt buộc ở cả 3 phía:**
   - Mọi endpoint danh sách (`GET /complaints/my/events`, `GET /organizer/complaints`, `GET /admin/complaints`) đều nhận `page`, `perPage` (giới hạn `1..100` theo `PaginationQueryDto`) và trả `meta: { total, page, perPage, pageCount }`.

---

### 3. Bảng Test Case & Output kỳ vọng (Contract)

#### Nhóm 1 — Customer (`MyComplaintsController` & `/profile/complaints`)

| Mã AC | Kịch bản (Given / When) | Output kỳ vọng (HTTP Status, JSON, DB & UI) |
| :--- | :--- | :--- |
| **AC-CUS-01** | Khách chưa đăng nhập gọi bất kỳ endpoint `/complaints/*` nào | `401 Unauthorized` |
| **AC-CUS-02** | User gọi `GET /complaints/my/events?page=1&perPage=10&categoryId=2&search=...` | `200 OK`; trả `data` + `meta` phân trang đúng theo danh mục sự kiện `categoryId=2`, chỉ gồm các sự kiện user có vé `USED` và `event.organizerId !== userId`; mỗi item kèm `usedTiers`, `organizerComplaint`, `adminComplaint`; gọi `GET /complaints/my/events/:eventId` trả chi tiết tương ứng của sự kiện đó |
| **AC-CUS-03** | User là Organizer có vé `USED` thuộc sự kiện do chính mình tổ chức (`event.organizerId === userId`) | Sự kiện đó **không xuất hiện** trong `GET /complaints/my/events`; gọi `GET /complaints/my/events/:eventId` hoặc `POST /complaints` trả `403 Forbidden` (*"Nhà tổ chức không thể tự khiếu nại sự kiện của chính mình"*) |
| **AC-CUS-04** | User chỉ có vé `VALID` hoặc `CANCELLED` (chưa `USED`) gọi `GET /complaints/my/events/:eventId` hoặc `POST /complaints` | `403 Forbidden` (*"Bạn cần có vé đã check-in (USED) tại sự kiện này mới có thể gửi khiếu nại"*) |
| **AC-CUS-05** | User mua 2 hạng vé `USED` (`101`, `102`), gửi `POST /complaints` cho `target: "ORGANIZER"` và gửi tiếp 1 đơn `target: "ADMIN"` trên cùng `eventId` | Cả 2 đều `201 Created`; mỗi đơn có `target` riêng, `status = "PENDING"`, lưu snapshot hạng vé vào `complaint_ticket_tiers`; truyền thừa `rating` hoặc `images` (mảng) hoặc `target` sai bị `ValidationPipe` chặn `400 Bad Request` |
| **AC-CUS-06** | User gửi `POST /complaints` với `selectedTierIds` chứa ID hạng vé chưa `USED` hoặc của sự kiện khác | `400 Bad Request` (*"Hạng vé được chọn không hợp lệ hoặc chưa được check-in cho sự kiện này"*) |
| **AC-CUS-07** | User gửi `POST /complaints` lần 2 cho cùng `(eventId, target)` đã gửi trước đó | `409 Conflict` (*"Bạn đã gửi khiếu nại tới Nhà tổ chức / Quản trị viên cho sự kiện này rồi"*) |
| **AC-CUS-08** | User gửi `PATCH /complaints/:id` với `{ imageUrl: null, title, content }` khi `status === "PENDING"` | `200 OK`; cập nhật nội dung, snapshot hạng vé (nếu đổi `selectedTierIds`) và xóa sạch ảnh cũ (`imageUrl = null`) |
| **AC-CUS-09** | User sửa hoặc xóa (`PATCH`/`DELETE /complaints/:id`) khi `status === "PROCESSING" | "RESOLVED"`, hoặc bài của người khác | `403 Forbidden` (khóa chỉnh sửa/xóa khi đã được tiếp nhận/phản hồi xử lý và chống IDOR) |
| **AC-CUS-10** | User xóa khiếu nại của mình khi `status === "PENDING"` (`DELETE /complaints/:id`) | `200 OK`; bản ghi bị xóa khỏi `event_complaints` (cascade xóa `complaint_ticket_tiers`), kênh đó trên sự kiện quay về trạng thái chưa gửi khiếu nại |

#### Nhóm 2 — Organizer (`OrganizerComplaintsController` & `/organizer/complaints`)

| Mã AC | Kịch bản (Given / When) | Output kỳ vọng (HTTP Status, JSON, DB & UI) |
| :--- | :--- | :--- |
| **AC-ORG-01** | Tài khoản `CUSTOMER` hoặc `STAFF` gọi bất kỳ endpoint `/organizer/complaints*` nào | `403 Forbidden` (`RolesGuard`) |
| **AC-ORG-02** | `ORGANIZER` gọi `GET /organizer/complaints?page=1&perPage=10` | `200 OK`; trả `data` + `meta` phân trang chỉ chứa khiếu nại có `target = ORGANIZER` thuộc sự kiện `organizerId === currentUser.sub` (hoàn toàn không thấy khiếu nại `ADMIN`); không trả `email`/`phone` của khách; hiển thị `status`, `organizerReply`, `organizerRepliedAt` |
| **AC-ORG-03** | `ORGANIZER` chọn lọc `categoryId` (kèm tùy chọn `handlingStatus = "pending" \| "resolved"` và `search`) | `200 OK`; truy vấn lọc `complaint.target = 'ORGANIZER'`, `event.categoryId = :categoryId` và trạng thái khớp bộ lọc, trả danh sách khiếu nại + `meta` phân trang chỉ trong phạm vi sự kiện của chính Organizer đó |
| **AC-ORG-04** | `ORGANIZER` gửi `PATCH /organizer/complaints/:id/reply` với `{ reply: "..." }` cho đơn `PENDING` kênh `ORGANIZER` thuộc sự kiện của mình | `200 OK`; DB cập nhật `status = 'RESOLVED'`, `organizer_reply`, `organizer_replied_at`, `handled_by = organizerId`, `handled_at`; khóa chỉnh sửa cả phía Customer lẫn Organizer |
| **AC-ORG-05** | `ORGANIZER` cố phản hồi đơn đã `RESOLVED`, bỏ trống `reply`, hoặc truy cập/phản hồi đơn kênh `ADMIN` / đơn của Organizer khác | `400 Bad Request` nếu đã `RESOLVED` hoặc thiếu nội dung; `404 Not Found` nếu là đơn kênh `ADMIN`; `403 Forbidden` nếu đơn của Organizer khác |

#### Nhóm 3 — Admin (`AdminComplaintsController` & `/admin/complaints`)

| Mã AC | Kịch bản (Given / When) | Output kỳ vọng (HTTP Status, JSON, DB & UI) |
| :--- | :--- | :--- |
| **AC-ADM-01** | Tài khoản không phải `ADMIN` gọi endpoint `/admin/complaints*` | `403 Forbidden` (`RolesGuard`) |
| **AC-ADM-02** | `ADMIN` gọi `GET /admin/complaints` hoặc `GET /admin/complaints/:id` | `200 OK`; `GET /admin/complaints` chỉ đếm KPI và lọc các đơn có `target = ADMIN` (hoàn toàn ẩn các đơn kênh `ORGANIZER`); `GET /admin/complaints/:id` trả `404 Not Found` nếu ID thuộc kênh `ORGANIZER`, và trả chi tiết đầy đủ nếu thuộc kênh `ADMIN` |
| **AC-ADM-03** | `ADMIN` bấm **Xác nhận sẽ xử lý** (`PATCH /admin/complaints/:id/handle` với `{ status: "PROCESSING", adminReply? }`) | `200 OK` (chỉ được thực hiện 1 lần từ `PENDING` trên đơn kênh `ADMIN`); DB cập nhật `status = 'PROCESSING'`, `intake_reply`, `handled_by = adminId`, `handled_at = NOW()`; khóa sửa/xóa bên Customer |
| **AC-ADM-04** | `ADMIN` chốt xử lý trực tiếp từ `PENDING` (cả ở *Xem chi tiết & Xử lý* lẫn *Chốt kết quả xử lý*) hoặc từ `PROCESSING` (`PATCH /admin/complaints/:id/handle` với `{ status: "RESOLVED", adminReply: "..." }`) | `200 OK`; DB lưu `status = 'RESOLVED'`, giữ nguyên `intake_reply`, cập nhật `admin_reply`, `admin_replied_at`, `handled_by`, `handled_at`; bên Customer thấy ngay nội dung phản hồi của Admin ở tab `ADMIN` và khóa chỉnh sửa/xóa |
| **AC-ADM-05** | `ADMIN` chốt `status: "RESOLVED"` nhưng bỏ trống `adminReply`, cố cập nhật đơn đã `RESOLVED`, hoặc gọi `/handle` lên đơn kênh `ORGANIZER` | `400 Bad Request` nếu thiếu phản hồi hoặc đã `RESOLVED`; `404 Not Found` nếu đơn thuộc kênh `ORGANIZER` |

---

### 4. Hợp đồng UI/UX chi tiết cho hệ thống Khiếu nại (`f:\fetmdt`)

| Mã AC-FE | Màn hình / Thành phần | Yêu cầu bắt buộc & Output giao diện kỳ vọng |
| :--- | :--- | :--- |
| **AC-FE-01** | **Sidebar Cá nhân, Breadcrumb & Bảng Khiếu nại đồng bộ Admin** | `ProfileSidebar` có mục `Khiếu nại` (`/profile/complaints`) gọn sạch, không nhồi bộ lọc hay danh sách con thừa vào sidebar. Trang `/profile/complaints` dùng đúng bộ **`DataTable` + `DataTableToolbar` + `DataTablePagination` (`useServerTableFetch`)** đồng bộ với trang Admin, hỗ trợ lọc theo **Danh mục sự kiện (`categoryId`)**, tìm kiếm, chọn số dòng/trang và phân trang đầy đủ trong trang. Breadcrumb trên `ProfileHeader` hiển thị rõ **`Tài khoản > Khiếu nại > <Tên sự kiện>`**. |
| **AC-FE-02** | **Vùng phải màn hình Cá nhân (2 tab độc lập, không dùng Popup)** | Khi chọn 1 sự kiện từ bảng danh sách (`/profile/complaints/[eventId]`), toàn bộ workspace hiển thị **trực tiếp chiếm vùng bên phải màn hình (`SidebarInset`)** — **cấm dùng modal `Dialog`**. Dưới thẻ tóm tắt sự kiện có **2 tab (`Khiếu nại Nhà tổ chức` | `Khiếu nại Quản trị viên`)** cho phép viết/xem/sửa/xóa độc lập cho từng bên: cụm checkbox chọn hạng vé đồng nhất cho cả 1 hoặc nhiều hạng `USED` (tự tích sẵn, bắt buộc giữ ít nhất 1), ô Tiêu đề, ô Nội dung, ô **upload tối đa 1 ảnh** (preview + nút X xóa + click phóng to), nút Gửi / Lưu / Xóa (ẩn/khóa khi `status !== "PENDING"` kèm cảnh báo đỏ ở đầu). Phía dưới hiển thị khối phản hồi riêng của đúng bên đó (`organizerReply` từ BTC hoặc `adminReply` từ Quản trị viên). Không hiển thị sao. |
| **AC-FE-03** | **Sidebar Organizer & `/organizer/complaints`** | `OrganizerSidebar` có mục `Khiếu nại` (`/organizer/complaints`), bọc `<RoleGuard allowedRoles={['ORGANIZER']}>`. Hàng trên cùng đặt ngang tiêu đề + Search + Dropdown **`Danh mục`** (`categoryId`, dùng `categoriesService.getPublicCategories()` giống bên Customer) + nút Làm mới; không còn lọc sự kiện hay hạng ghế, không có lọc sao hay hiển thị sao. |
| **AC-FE-04** | **Tabs 2 trạng thái & Form phản hồi inline bên Organizer** | Dưới hàng đầu dùng bộ **`Tabs` (`@base-ui/react/tabs` sẵn có)** lọc 3 tab `Tất cả / Chờ xử lý / Đã xử lý`. Mỗi thẻ hiển thị badge *Chờ xử lý* / *Đã xử lý*, hạng ghế, tiêu đề, nội dung, ảnh nếu có; với đơn `PENDING` cho phép bấm mở **form phản hồi inline ngay trên thẻ** (không dùng popup) để nhập phản hồi & chốt `RESOLVED`; với đơn `RESOLVED` chỉ đọc nội dung `organizerReply` đã phản hồi (khóa chỉnh sửa), kèm **`PaginationBar`**. |
| **AC-FE-05** | **Sidebar Admin, KPI, `/admin/complaints` & `/admin/complaints/[id]`** | `AdminSidebar` có mục `Khiếu nại` (`/admin/complaints`), bọc `<RoleGuard allowedRoles={['ADMIN']}>`, Breadcrumb hiển thị **`Quản trị hệ thống > Khiếu nại > #<id> · <Tiêu đề>`**. Phía trên bảng hiển thị 4 thẻ thống kê KPI chỉ tính đơn kênh `ADMIN` (`Tổng khiếu nại`, `Chờ xử lý`, `Đang xử lý`, `Hoàn thành xử lý`). Bảng ngoài hiển thị gọn (`#id`, Tên sự kiện, Tên người khiếu nại, Trạng thái, Ngày gửi, Thao tác — không hiện tiêu đề khiếu nại, địa điểm/BTC hay email khách hàng ở bảng ngoài). Bấm chi tiết hoặc chốt xử lý điều hướng trực tiếp sang `/admin/complaints/[id]`: có thể **chốt xử lý ngay trong `Xem chi tiết & Xử lý`** khi đơn đơn giản hoặc mở `Chốt kết quả xử lý`; một khi đơn đã `RESOLVED` thì khóa chỉnh sửa hoàn toàn. |
