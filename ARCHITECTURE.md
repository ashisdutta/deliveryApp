# DeliveryApp — Architecture & Full Codebase Audit

**Audit Date:** 2026-12-19  
**Scope:** Complete file-by-file inspection of `deliveryApp` (application code untouched).  
**Assumed Load:** Small-to-medium multi-user production traffic (concurrent customers, restaurant owners, and super admins) running on one or more Node processes behind a reverse proxy.

---

## 1. Project Overview & Technology Stack

`deliveryApp` is a REST API backend for a multi-restaurant food delivery platform. Customers authenticate via phone/OTP, manage delivery addresses, browse city-scoped approved restaurants, preview distance-based delivery pricing, and place Cash-on-Delivery (COD) or Razorpay online orders. Restaurant owners register restaurants, manage menus, and progress order statuses. Super admins approve/suspend restaurants and manage global distance-based delivery pricing slabs.

| Layer | Technology | Version / Config | Source |
| :--- | :--- | :--- | :--- |
| Runtime | Node.js (ESM) | `22` (`.nvmrc`), `"type": "module"` | [package.json](package.json), [.nvmrc](.nvmrc) |
| Language | TypeScript | `strict: true`, `module: "nodenext"` | [tsconfig.json](tsconfig.json) |
| Web Framework | Express | `^5.2.1` | [src/index.ts](src/index.ts) |
| ORM & Database | Prisma + PostgreSQL | `prisma` / `@prisma/client` `^7.7.0`, `@prisma/adapter-pg`, `pg` `^8.20.0` | [prisma/schema.prisma](prisma/schema.prisma), [src/lib/prisma.ts](src/lib/prisma.ts) |
| Validation | Zod | `^4.3.6` | [src/types/types.ts](src/types/types.ts) |
| Auth | JWT | `jsonwebtoken` `^9.0.3` (HS256, 30d expiry) | [src/middlewares/authMiddleware.ts](src/middlewares/authMiddleware.ts) |
| Payments | Razorpay | `razorpay` `^2.9.6` | [src/controllers/orderController.ts](src/controllers/orderController.ts) |
| Media Auth | ImageKit | `imagekit` `^6.0.0` | [src/controllers/uploadController.ts](src/controllers/uploadController.ts) |
| Testing | Jest + ts-jest | `jest` `^30.3.0`, `ts-jest` `^29.4.9`, ESM mode | [jest.config.js](jest.config.js), [src/tests/](src/tests/) |
| Dev Runner | tsx | `^4.21.0` (`tsx watch src/index.ts`) | [package.json](package.json) |

---

## 2. Complete Directory Structure & File Responsibilities

```text
deliveryApp/
├── .env                          # Local environment secrets (not committed)
├── .gitignore                    # Ignores node_modules, .env, /dist, firebase-service-account.json
├── .nvmrc                        # Pins Node.js v22
├── ARCHITECTURE.md               # This architecture & audit document
├── jest.config.js                # Jest ESM + ts-jest + dotenv configuration
├── package.json                  # Dependencies and npm scripts (test, build, start, dev)
├── package-lock.json             # Locked dependency tree
├── prisma.config.ts              # Prisma 7 config pointing to schema, migrations, DATABASE_URL
├── tsconfig.json                 # Strict TypeScript config (rootDir: ./src, outDir: ./dist)
├── prisma/
│   ├── schema.prisma             # PostgreSQL data model (7 models, 3 enums)
│   └── migrations/               # 12 SQL migrations + migration_lock.toml
└── src/
    ├── index.ts                  # Express app setup, CORS, JSON parser, /api mount, server listen
    ├── controllers/
    │   ├── authController.ts     # sendOtp, verifyOtp (mock OTP), logout, sanitizePhone
    │   ├── customerController.ts # Public restaurant feed, search, popular/category items, menu
    │   ├── deliveryPriceController.ts # CRUD + overlap validation for DeliverySlab
    │   ├── orderController.ts    # Price preview, COD/Razorpay checkout, verify, cancel/refund, status, dashboard
    │   ├── restaurantController.ts # Owner restaurant/menu CRUD, toggle open, admin approval
    │   ├── uploadController.ts   # ImageKit client-side upload auth signature
    │   └── userController.ts     # Profile get/update, user address CRUD + default management
    ├── generated/prisma/         # Stale/leftover generated Prisma client files
    ├── lib/
    │   ├── authConfig.ts         # getJwtSecret() — throws if JWT_SECRET is missing
    │   ├── priceCalculator.ts    # Haversine distance, slab lookup, 5% GST, item/restaurant validation
    │   └── prisma.ts             # PrismaClient singleton using PrismaPg adapter
    ├── middlewares/
    │   ├── authMiddleware.ts     # protect (JWT verify -> req.user) and restrictTo(...roles)
    │   └── rateLimiter.ts        # In-memory IP rate limiter (bypassed under Jest)
    ├── routes/
    │   ├── app.ts                # /api/health + mounts 7 domain routers
    │   ├── authRoutes.ts         # /api/auth/*
    │   ├── customerRoutes.ts     # /api/customer/*
    │   ├── deliveryPriceSlabRoutes.ts # /api/slab/*
    │   ├── orderRoutes.ts        # /api/order/*
    │   ├── restaurantRoutes.ts   # /api/restaurant/*
    │   ├── uploadRoutes.ts       # /api/upload/*
    │   └── userRoutes.ts         # /api/user/*
    ├── tests/
    │   ├── auth.test.ts          # Auth/OTP & JWT config tests (mocked Prisma)
    │   ├── ordersRestaurants.test.ts # Orders, Razorpay verify, state machine, menu soft-delete (mocked Prisma)
    │   ├── testHelper.ts         # In-process HTTP dispatcher (no TCP port bind)
    │   └── userAddress.test.ts   # User profile, address defaults/soft-delete, ownership checks (mocked Prisma)
    └── types/
        ├── definitions.ts        # JwtPayload interface + Express.Request.user augmentation
        └── types.ts              # Zod request validation schemas & inferred TS types
```

---

## 2. Complete Directory Structure & File Responsibilities (Updated for Super Admin)

In addition to the core customer/owner/order modules, the Super Admin module adds:
- `src/routes/adminRoutes.ts` — `/api/admin/*` router protected by `protect` + `requireSuperAdmin`
- `src/controllers/admin/` — `dashboardController.ts`, `restaurantController.ts`, `menuController.ts`, `userController.ts`, `deliveryPricingController.ts`, `auditController.ts`
- `src/services/admin/` — `auditService.ts`, `dashboardService.ts`, `restaurantAdminService.ts`, `menuAdminService.ts`
- `src/lib/dateUtils.ts` — Bounded pagination & `Asia/Kolkata` (`+05:30`) date-range helpers
- `src/types/adminTypes.ts` — Zod validation schemas for admin approval, menu moderation, and document review
- `src/tests/admin.test.ts` — Unit/integration-style tests for RBAC, session revocation, approval state machine, moderation bypass prevention, dashboard, and audit logs
- `ADMIN_API.md` — Complete Super Admin API & frontend handoff reference

---

## 3. System Architecture & Diagrams

### High-Level Request Architecture

```mermaid
flowchart TD
    Client["Mobile / Web Client"] -->|"HTTP/JSON"| App["src/index.ts (CORS *, express.json)"]
    App -->|"/api"| Router["src/routes/app.ts"]

    Router -->|"/health"| Health["200 OK"]
    Router -->|"/auth"| AuthR["authRoutes (rateLimiter)"] --> AuthC["authController"]
    Router -->|"/customer"| CustR["customerRoutes (public)"] --> CustC["customerController"]
    Router -->|"/user"| UserR["userRoutes (protect)"] --> UserC["userController"]
    Router -->|"/restaurant"| RestR["restaurantRoutes (protect, restrictTo)"] --> RestC["restaurantController"]
    Router -->|"/order"| OrderR["orderRoutes (protect, restrictTo)"] --> OrderC["orderController"]
    Router -->|"/slab"| SlabR["deliveryPriceSlabRoutes (protect, SUPER_ADMIN)"] --> SlabC["deliveryPriceController"]
    Router -->|"/upload"| UpR["uploadRoutes (protect)"] --> UpC["uploadController"]

    OrderC --> Calc["priceCalculator.ts"]
    OrderC --> Rzp["Razorpay SDK"]
    UpC --> IK["ImageKit SDK"]
    AuthC & CustC & UserC & RestC & OrderC & SlabC & Calc --> Prisma["prisma.ts (PrismaPg)"] --> PG[("PostgreSQL")]
```

### Online Checkout & Verification Sequence

```mermaid
sequenceDiagram
    actor User
    participant API as "orderController"
    participant Calc as "priceCalculator"
    participant Rzp as "Razorpay API"
    participant DB as "PostgreSQL"

    User->>API: "POST /api/order/place-order (ONLINE)"
    API->>Calc: "Validate restaurant, address, items, slabs"
    Calc->>DB: "Parallel reads (MenuItem, Restaurant, Address, DeliverySlab)"
    DB-->>Calc: "Records"
    Calc-->>API: "subTotal, taxAmount, deliveryFee, totalAmount"
    API->>Rzp: "orders.create(amount in paise)"
    Rzp-->>API: "razorpayOrder.id"
    API->>DB: "order.create(status=PENDING, paymentStatus=PENDING)"
    DB-->>API: "Order"
    API-->>User: "201 + paymentDetails"
    User->>API: "POST /api/order/verify-payment (signature)"
    API->>API: "HMAC-SHA256 + timingSafeEqual"
    API->>DB: "order.update(paymentStatus=PAID, status=PENDING)"
    API-->>User: "200 Payment verified"
```

### Order Status State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING: "COD or Online checkout"
    PENDING --> ACCEPTED: "Owner/Admin"
    PENDING --> PREPARING: "Owner/Admin"
    PENDING --> CANCELLED: "Customer / Owner / Admin / Payment Failed"
    ACCEPTED --> PREPARING: "Owner/Admin"
    ACCEPTED --> CANCELLED: "Customer / Owner / Admin"
    PREPARING --> OUT_FOR_DELIVERY: "Owner/Admin"
    PREPARING --> CANCELLED: "Owner/Admin only"
    OUT_FOR_DELIVERY --> DELIVERED: "Owner/Admin"
    DELIVERED --> [*]
    CANCELLED --> [*]
```

---

## 4. API Endpoints, Authentication & Authorization

### Authentication & Authorization Model
- **Authentication (`protect` in `src/middlewares/authMiddleware.ts:L6-34`):** Extracts `Authorization: Bearer <token>`, verifies with `getJwtSecret()`, and attaches `req.user = { userId, role }`.
- **Authorization (`restrictTo(...roles)` in `src/middlewares/authMiddleware.ts:L36-46`):** Checks `req.user.role` against allowed `Role` values (`CUSTOMER`, `RESTAURANT_OWNER`, `SUPER_ADMIN`). Ownership of a restaurant or order is verified inside controllers (`restaurant.ownerId === userId` or `order.userId === userId`).

### Endpoint Inventory

| Method | Path | Auth / Role | Controller | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Inline (`routes/app.ts`) | Health check |
| `POST` | `/api/auth/sendOtp` | Public + `sendOtpLimiter` (5/min) | `authController.sendOtp` | Mock OTP send |
| `POST` | `/api/auth/verifyOtp` | Public + `verifyOtpLimiter` (10/min) | `authController.verifyOtp` | Verify OTP, auto-register, issue 30d JWT |
| `POST` | `/api/auth/logout` | Public | `authController.logout` | Stateless logout message |
| `GET` | `/api/user/me` | `protect` | `userController.getUserProfile` | Current user + `isProfileComplete` |
| `PUT` | `/api/user/update` | `protect` | `userController.updateUser` | Update `name` (blocks `phone` change) |
| `POST` | `/api/user/address` | `protect` | `userController.addAddress` | Add address (manages `isDefault`) |
| `GET` | `/api/user/addresses` | `protect` | `userController.getMyAddresses` | List active user addresses |
| `GET` | `/api/user/addresses/default` | `protect` | `userController.getDefaultAddress` | Get default or newest active address |
| `PATCH` | `/api/user/address/:id` | `protect` | `userController.updateAddress` | Update owned address |
| `PATCH` | `/api/user/addresses/:id/default` | `protect` | `userController.setActiveAddress` | Set address as default |
| `DELETE` | `/api/user/address/:id` | `protect` | `userController.deleteAddress` | Soft-delete address, promote fallback |
| `POST` | `/api/restaurant/add-restaurant` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `restaurantController.addRestaurant` | Create restaurant + 1:1 address |
| `POST` | `/api/restaurant/add-item` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `restaurantController.addItem` | Add menu item to owned restaurant |
| `PATCH` | `/api/restaurant/item/:id` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `restaurantController.updateItem` | Update owned menu item |
| `DELETE` | `/api/restaurant/delete-item/:id` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `restaurantController.deleteItem` | Soft-delete owned menu item |
| `PATCH` | `/api/restaurant/:id/toggle-status` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `restaurantController.toggleRestaurantStatus` | Toggle `isOpen` |
| `GET` | `/api/restaurant/my-restaurants` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `restaurantController.getMyRestaurants` | List owned restaurants (all for admin) |
| `GET` | `/api/restaurant/owner/:id` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `restaurantController.getOwnerRestaurantById` | Get owned restaurant details |
| `GET` | `/api/restaurant/pending` | `SUPER_ADMIN` | `restaurantController.getPendingRestaurants` | List `PENDING` restaurants |
| `PATCH` | `/api/restaurant/:id/approval` | `SUPER_ADMIN` | `restaurantController.updateRestaurantApproval` | Set `APPROVED`/`REJECTED`/`SUSPENDED` |
| `GET` | `/api/restaurant/:id/items` | `protect` (missing role/owner check) | `restaurantController.itemList` | List restaurant menu items |
| `GET` | `/api/customer/restaurants` | Public | `customerController.getAllRestaurants` | City-filtered open/approved restaurants |
| `GET` | `/api/customer/restaurants/:id` | Public | `customerController.getRestaurantById` | Approved restaurant + available items |
| `GET` | `/api/customer/restaurants/:restaurantId/items` | Public | `customerController.getRestaurantMenu` | Available items for approved restaurant |
| `GET` | `/api/customer/search` | Public | `customerController.searchMenu` | Search restaurants & items (`q`, `city`) |
| `GET` | `/api/customer/popular-items` | Public | `customerController.getPopularItems` | Up to 10 available items |
| `GET` | `/api/customer/item` | Public | `customerController.getCategoryItems` | Random discovery items by `category`/`city` |
| `POST` | `/api/order/calculate-price` | `protect` | `orderController.calculateOrderPrice` | Preview subtotal, GST, delivery fee |
| `POST` | `/api/order/place-order` | `protect` | `orderController.placeOrder` | Place COD or Razorpay order |
| `POST` | `/api/order/verify-payment` | `protect` | `orderController.verifyPayment` | Verify Razorpay HMAC signature |
| `POST` | `/api/order/:id/payment-failed` | `protect` | `orderController.markPaymentFailed` | Mark failed online payment `CANCELLED` |
| `GET` | `/api/order/history` | `protect` | `orderController.orderHistory` | List user's paid/COD orders |
| `GET` | `/api/order/customer-order` | `protect` | `orderController.getCustomerOrders` | Paginated `ongoing` / `history` orders |
| `GET` | `/api/order/:id` | `protect` | `orderController.getOrderDetails` | Get user's single order details |
| `PATCH` | `/api/order/:id/cancel` | `protect` | `orderController.cancelOrder` | Cancel `PENDING`/`ACCEPTED` order + refund |
| `GET` | `/api/order/restaurant/:restaurantId` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `orderController.getRestaurantOrders` | List paid/COD orders for restaurant |
| `GET` | `/api/order/restaurant/:restaurantId/dashboard` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `orderController.getDashboardStats` | Today's order count & revenue |
| `PATCH` | `/api/order/:id/status` | `RESTAURANT_OWNER`, `SUPER_ADMIN` | `orderController.updateOrderStatus` | Advance order state machine |
| `GET` | `/api/slab/` | `protect` | `deliveryPriceController.getDeliverySlabs` | List all slabs or match `?distance=` |
| `POST` | `/api/slab/` | `SUPER_ADMIN` | `deliveryPriceController.addDeliverySlab` | Create non-overlapping slab |
| `PUT` | `/api/slab/:id` | `SUPER_ADMIN` | `deliveryPriceController.updateDeliverySlab` | Update slab with overlap check |
| `DELETE` | `/api/slab/:id` | `SUPER_ADMIN` | `deliveryPriceController.deleteDeliverySlab` | Delete slab |
| `GET` | `/api/upload/imagekit-auth` | `protect` | `uploadController.getImageKitAuth` | ImageKit client upload signature |

---

## 5. Database Schema, Relationships, Indexes & Migrations

### Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o{ Address : "has (userId)"
    User ||--o{ Order : "places (userId)"
    Restaurant ||--o| Address : "located at (restaurantId)"
    Restaurant ||--o{ MenuItem : "offers (restaurantId)"
    Restaurant ||--o{ Order : "receives (restaurantId)"
    Address ||--o{ Order : "delivered to (addressId)"
    Order ||--|{ OrderItem : "contains (orderId)"
    MenuItem ||--o{ OrderItem : "ordered in (menuItemId)"
    DeliverySlab {
        string id PK
        float minDistance
        float maxDistance
        float price
    }
```

### Models, Constraints & Indexes (`prisma/schema.prisma`)
- **`User`:** `phone` `@unique`, `role` (`Role` enum, default `CUSTOMER`).
- **`Restaurant`:** `@@index([ownerId])`. `ownerId` is a plain `String` (no foreign key relation to `User`). `status` (`ApprovalStatus`, default `PENDING`), `isVerified` (default `false`), `isOpen` (default `true`).
- **`Address`:** `userId` (`onDelete: Cascade`, `@@index([userId])`), `restaurantId` (`@unique`, `onDelete: Cascade`), `isDeleted` (default `false`), `isDefault` (default `false`).
- **`MenuItem`:** `restaurantId` (`onDelete: Cascade`, `@@index([restaurantId])`), `category` (`ItemCategory` enum, default `OTHERS`), `isVeg` (default `true`), `isAvailable` (default `true`), `isDeleted` (default `false`).
- **`Order`:** `@@index([userId])`, `@@index([restaurantId])`. Restricts delete on `User`, `Restaurant`, `Address`. `paymentMethod` (`"ONLINE"`/`"COD"`), `paymentStatus` (`"PENDING"`, `"PAID"`, `"FAILED"`, `"COD_PENDING"`, `"REFUNDED"`, `"REFUND_PENDING"` in code).
- **`OrderItem`:** `orderId` (`onDelete: Cascade`, `@@index([orderId])`), `menuItemId` (restrict delete). Snapshots `priceAtBuy` and `instructions`.
- **`DeliverySlab`:** Global `[minDistance, maxDistance)` ranges; no indexes beyond PK.

### Migration History (`prisma/migrations/`)
13 migrations track the schema evolution through `20261205214000_add_payment_method_veg_instructions` and `20261219154500_add_super_admin_models` (adds `User.tokenVersion`, `Restaurant` review/rejection/suspension fields, `MenuItem` moderation & timestamp fields, `RestaurantStatusHistory`, `RestaurantDocument`, and `AdminAuditLog`). Note: `Restaurant.ownerId` remains a `String` because 2 existing rows in the database reference a missing `User` ID; clean up or backfill before adding a strict foreign key constraint.

---

## 6. End-to-End Business Logic & Data Flows

1. **Onboarding & Profile Completeness:** `verifyOtp` strips non-digits and takes the last 10 digits (`sanitizePhone`), auto-creates a `CUSTOMER` if absent, and computes `isProfileComplete = Boolean(name?.trim() && activeAddresses.length > 0)`.
2. **Address Default Management:** Adding an address when `activeCount === 0` or `isDefault !== false` clears `isDefault` on all other active addresses in a `$transaction`. Deleting the default address soft-deletes it (`isDeleted: true, isDefault: false`) and promotes the newest remaining active address.
3. **Price Calculation (`src/lib/priceCalculator.ts`):** Queries `MenuItem`, `Restaurant` (+ `Address`), `Address` (scoped to `userId` and `isDeleted: false`), and `DeliverySlab` in parallel. Requires `restaurant.isVerified && status === "APPROVED" && isOpen`, non-null lat/lon on both addresses, and all items available. Computes Haversine straight-line distance, matches `minDistance <= distance < maxDistance`, adds 5% GST (`toFixed(2)`), and sets `discountAmount = 0`.
4. **Order Visibility Filter:** `PAID_OR_COD_FILTER` (`src/controllers/orderController.ts:L26-31`) hides abandoned `ONLINE` `PENDING` orders from `orderHistory`, `getCustomerOrders`, `getRestaurantOrders`, and `getDashboardStats`.
5. **Cancellation & Refunds:** Customers can cancel `PENDING` or `ACCEPTED` orders; owners/admins can also cancel `PREPARING`. If `paymentMethod === "ONLINE" && paymentStatus === "PAID" && razorpayPaymentId`, `attemptRefundIfPaid` calls Razorpay's refund API and sets `REFUNDED` (or `REFUND_PENDING` on gateway failure).

---

## 7. External Integrations

| Integration | Purpose | Configuration | Failure Behavior |
| :--- | :--- | :--- | :--- |
| PostgreSQL | Primary persistence via `PrismaPg` | `DATABASE_URL` | Queries fail with 500 (or 400 in raw `error.message` handlers) |
| Razorpay | Online order creation, HMAC verification, refunds | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Lazy-initialized in `getRazorpay()`; throws if missing |
| ImageKit | Client upload auth parameters | `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT` | Eagerly initialized at module load in `uploadController.ts` |
| WhatsApp OTP | Intended OTP delivery | `DEV_OTP` (defaults to `"1234"`) | **Not integrated** — logs mock OTP to console |

---

## 8. Security Vulnerabilities

### [SEC-1] Mock/Static OTP Allows Full Authentication Bypass
- **Severity:** Critical
- **File:** [src/controllers/authController.ts](src/controllers/authController.ts#L7), [L60-L63](src/controllers/authController.ts#L60-L63)
- **Root Cause:** `verifyOtp` compares the user-supplied OTP against a single static `DEV_OTP` (`process.env.DEV_OTP || "1234"`). No per-user random OTP, expiry, or attempt counter exists.
- **Potential Impact:** Anyone knowing a 10-digit phone number—including `RESTAURANT_OWNER` and `SUPER_ADMIN` accounts—can authenticate with `"1234"` and receive a 30-day JWT.
- **Recommended Fix:** Generate random expiring per-phone OTPs stored in DB/Redis with attempt limits and integrate a real OTP provider; fail startup if `DEV_OTP` is used in production.
- **Verification Status:** **Confirmed** by code inspection and `auth.test.ts` (`otp: "1234"` logs in any mocked user).

### [SEC-2] Unapproved / Unowned Restaurant Menus Exposed to Any Logged-In User
- **Severity:** High
- **File:** [src/routes/restaurantRoutes.ts](src/routes/restaurantRoutes.ts#L80), [src/controllers/restaurantController.ts](src/controllers/restaurantController.ts#L179-L227)
- **Root Cause:** `GET /api/restaurant/:id/items` (`itemList`) uses `protect` without `restrictTo`, ownership verification (`restaurant.ownerId === userId`), or `status === "APPROVED"` filtering.
- **Potential Impact:** Any logged-in `CUSTOMER` can enumerate menu items (including unavailable ones) of `PENDING`, `REJECTED`, or `SUSPENDED` restaurants.
- **Recommended Fix:** Add `restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN")` and check `restaurant.ownerId === userId` (matching `getOwnerRestaurantById`).
- **Verification Status:** **Confirmed** by code inspection.

### [SEC-3] Rate Limiter Bypassable Behind Reverse Proxy
- **Severity:** Medium
- **File:** [src/middlewares/rateLimiter.ts](src/middlewares/rateLimiter.ts#L21), [src/index.ts](src/index.ts#L8)
- **Root Cause:** `createRateLimiter` keys by `req.ip`, while Express does not configure `app.set("trust proxy", ...)`.
- **Potential Impact:** Behind a reverse proxy/load balancer, `req.ip` resolves to the proxy's IP, causing all users to share one 5-req/min OTP bucket (denial of service) or allowing spoofing if headers are trusted inconsistently.
- **Recommended Fix:** Set `app.set("trust proxy", 1)` (matching deployment topology) and back rate limiting with a shared store (e.g., Redis) if running multiple instances.
- **Verification Status:** **Confirmed** by code inspection (risk manifests behind a proxy).

### [SEC-4] Internal Error Messages Leaked to Clients
- **Severity:** Medium
- **File:** [src/controllers/restaurantController.ts](src/controllers/restaurantController.ts#L64-L67), [L128-L131](src/controllers/restaurantController.ts#L128-L131); [src/controllers/orderController.ts](src/controllers/orderController.ts#L160-L163), [L314-L317](src/controllers/orderController.ts#L314-L317), [L355-L358](src/controllers/orderController.ts#L355-L358), [L411-L414](src/controllers/orderController.ts#L411-L414), [L732-L735](src/controllers/orderController.ts#L732-L735); [src/controllers/customerController.ts](src/controllers/customerController.ts#L66), [L105](src/controllers/customerController.ts#L105), [L173](src/controllers/customerController.ts#L173), [L213](src/controllers/customerController.ts#L213), [L357](src/controllers/customerController.ts#L357)
- **Root Cause:** Catch blocks return raw `error.message` (often as HTTP `400` for any `Error` instance, or in `500` JSON `error` fields).
- **Potential Impact:** Prisma/PostgreSQL errors expose table/column/constraint details and return misleading `400 Bad Request` status codes.
- **Recommended Fix:** Return `400` only for explicit domain/validation errors and `500` with a generic message for unexpected failures.
- **Verification Status:** **Confirmed** by code inspection.

### [SEC-5] Open CORS Policy (`origin: "*"`)
- **Severity:** Low
- **File:** [src/index.ts](src/index.ts#L12-L18)
- **Root Cause:** `cors({ origin: "*" })` allows requests from any web origin.
- **Potential Impact:** Low for Bearer-token mobile clients, but increases exposure if any web admin panel is hosted alongside it.
- **Recommended Fix:** Restrict `origin` via a `CORS_ORIGIN` environment variable in production.
- **Verification Status:** **Confirmed** by code inspection.

---

## 9. Bugs, Race Conditions & Edge Cases

### [BUG-1] TypeScript Build (`npm run build`) Fails Due to Stale Prisma Types & Unix `cp` Command
- **Severity:** Critical
- **File:** [src/controllers/orderController.ts](src/controllers/orderController.ts#L184), [L397](src/controllers/orderController.ts#L397), [L558](src/controllers/orderController.ts#L558), [L576](src/controllers/orderController.ts#L576), [L670](src/controllers/orderController.ts#L670); [package.json](package.json#L8)
- **Root Cause:** `node_modules/@prisma/client` types have not been regenerated since migration `20261205214000_add_payment_method_veg_instructions` added `paymentMethod`. Additionally, `package.json` runs `cp -r src/generated dist/generated` even though `prisma/schema.prisma` no longer outputs to `src/generated/prisma` (and `cp -r` is non-portable on Windows CMD/PowerShell).
- **Potential Impact:** `npm run build` and `npm start` fail immediately with 5 `TS2339`/`TS2345` compilation errors.
- **Recommended Fix:** Run `npx prisma generate`, add `prisma generate` to `build`/`postinstall`, and remove the obsolete `src/generated` copy step.
- **Verification Status:** **Confirmed** by running `npm run build` and `npx tsc --noEmit` (exit code 1, 5 errors).

### [BUG-2] `verifyPayment` Can Reopen a `CANCELLED` Order
- **Severity:** High
- **File:** [src/controllers/orderController.ts](src/controllers/orderController.ts#L230-L284)
- **Root Cause:** `verifyPayment` checks `order.razorpayOrderId` and `order.paymentStatus === "PAID"`, then sets `paymentStatus: "PAID"` and `status: OrderStatus.PENDING` without checking if `order.status === OrderStatus.CANCELLED`.
- **Potential Impact:** If `markPaymentFailed` (or `cancelOrder`) cancels an order right before a delayed `verifyPayment` arrives with a valid Razorpay signature, the cancelled order is silently resurrected as `PENDING`.
- **Recommended Fix:** Reject `verifyPayment` when `order.status === OrderStatus.CANCELLED` (or initiate a refund).
- **Verification Status:** **Confirmed** by code inspection.

### [BUG-3] Non-Atomic Checkout & Missing Idempotency Key
- **Severity:** High
- **File:** [src/lib/priceCalculator.ts](src/lib/priceCalculator.ts#L43-L110), [src/controllers/orderController.ts](src/controllers/orderController.ts#L86-L150)
- **Root Cause:** `priceCalculator` reads item prices/availability outside any transaction, then `placeOrder` calls Razorpay and creates the `Order` separately, with no idempotency key.
- **Potential Impact:** Concurrent menu edits/disables between calculation and `order.create` can result in orders for unavailable items or stale prices; double-tapping checkout on mobile creates duplicate Razorpay and DB orders.
- **Recommended Fix:** Accept an idempotency key on `placeOrder` and re-verify availability/prices inside `prisma.$transaction` during order persistence.
- **Verification Status:** **Confirmed** by code inspection.

### [BUG-4] `getCustomerOrders` Crashes on `page <= 0` or `limit <= 0`
- **Severity:** High
- **File:** [src/controllers/orderController.ts](src/controllers/orderController.ts#L608-L610)
- **Root Cause:** `parseInt(req.query.page) || 1` and `parseInt(req.query.limit) || 10` allow negative numbers (e.g., `page=-1` or `limit=-5`), producing a negative `skip` or `take` passed to Prisma.
- **Potential Impact:** Prisma throws an error and returns `500` on invalid pagination query parameters; huge `limit` values can also dump all orders.
- **Recommended Fix:** Clamp `page = Math.max(1, parseInt(...) || 1)` and `limit = Math.min(50, Math.max(1, parseInt(...) || 10))`.
- **Verification Status:** **Confirmed** by code inspection.

### [BUG-5] Unrounded `subTotal` Floating-Point Drift
- **Severity:** Medium
- **File:** [src/lib/priceCalculator.ts](src/lib/priceCalculator.ts#L98-L134)
- **Root Cause:** `subTotal` accumulates `priceAtBuy * item.quantity` as an unrounded IEEE-754 float while `taxAmount` and `totalAmount` use `.toFixed(2)`.
- **Potential Impact:** `Order.subTotal` can be stored with floating-point noise (e.g., `59.970000000000006`) that disagrees with `totalAmount`.
- **Recommended Fix:** Round `subTotal` with `parseFloat(subTotal.toFixed(2))` (or compute in integer paise).
- **Verification Status:** **Confirmed** by code inspection.

### [BUG-6] Dashboard "Today" Uses Server Local Timezone
- **Severity:** Medium
- **File:** [src/controllers/orderController.ts](src/controllers/orderController.ts#L491-L492)
- **Root Cause:** `startOfToday.setHours(0, 0, 0, 0)` uses the host OS timezone.
- **Potential Impact:** On a UTC cloud server, "today" resets at 05:30 IST instead of 00:00 IST, misattributing early-morning Indian orders to the previous day.
- **Recommended Fix:** Compute midnight in `Asia/Kolkata` (or accept a timezone/offset).
- **Verification Status:** **Confirmed** by code inspection.

### [BUG-7] `getCategoryItems` Omits `Address.isDeleted = false` Filter
- **Severity:** Medium
- **File:** [src/controllers/customerController.ts](src/controllers/customerController.ts#L244), [L274](src/controllers/customerController.ts#L274)
- **Root Cause:** Raw SQL `INNER JOIN "Address" a ON a."restaurantId" = r.id` does not check `a."isDeleted" = false`.
- **Potential Impact:** Could match a soft-deleted restaurant address if one is ever marked deleted.
- **Recommended Fix:** Add `AND a."isDeleted" = false` (or replace with Prisma `findMany`).
- **Verification Status:** **Confirmed** by code inspection (potential risk as restaurant addresses are not currently soft-deleted by any endpoint).

### [BUG-8] `updateAddress` Can Leave User With Zero Default Addresses
- **Severity:** Medium
- **File:** [src/controllers/userController.ts](src/controllers/userController.ts#L133-L155)
- **Root Cause:** Unlike `deleteAddress` (which promotes the newest active address), `updateAddress` allows `{ isDefault: false }` on the current default address without promoting another.
- **Potential Impact:** User ends up with active addresses but none marked `isDefault: true` (mitigated slightly by `getDefaultAddress` fallback).
- **Recommended Fix:** Either ignore `isDefault: false` in `updateAddress` or promote another active address when clearing default.
- **Verification Status:** **Confirmed** by code inspection.

### [BUG-9] `getOrderDetails` Shows Unpaid Abandoned Orders & Blocks Owners
- **Severity:** Medium
- **File:** [src/controllers/orderController.ts](src/controllers/orderController.ts#L322-L361)
- **Root Cause:** `getOrderDetails` filters strictly by `{ id: orderId, userId }` and omits `PAID_OR_COD_FILTER`.
- **Potential Impact:** Customers can fetch abandoned `ONLINE` `PENDING` orders that `orderHistory` hides, while restaurant owners cannot use this endpoint to view single-order details.
- **Recommended Fix:** Decide whether owners/admins can view order details here and align visibility with `PAID_OR_COD_FILTER` if needed.
- **Verification Status:** **Confirmed** by code inspection.

### [BUG-10] `DeliverySlab` Upper Boundary `[min, max)` & Eager ImageKit Init
- **Severity:** Low
- **File:** [src/lib/priceCalculator.ts](src/lib/priceCalculator.ts#L119-L121), [src/controllers/deliveryPriceController.ts](src/controllers/deliveryPriceController.ts#L57-L61), [src/controllers/uploadController.ts](src/controllers/uploadController.ts#L5-L9)
- **Root Cause:** Slabs use `minDistance <= d < maxDistance`, so a distance equal to the highest `maxDistance` fails unless an open-ended slab exists. Separately, `uploadController.ts` instantiates `ImageKit` at module import time with `!` assertions.
- **Potential Impact:** Edge-distance deliveries fail; missing `IMAGEKIT_*` env vars crash app startup even if `/api/upload` is unused.
- **Recommended Fix:** Lazy-init ImageKit like `getRazorpay()`; document/ensure contiguous slabs covering max delivery radius.
- **Verification Status:** **Confirmed** by code inspection.

---

## 10. Performance & Scalability Issues

### [PERF-1] Unbounded In-Memory Rate Limiter Map (Memory Leak & Single-Process State)
- **Severity:** High
- **File:** [src/middlewares/rateLimiter.ts](src/middlewares/rateLimiter.ts#L12-L41)
- **Root Cause:** `store` is a `Map<string, RateRecord>` that inserts per-IP entries and never deletes expired ones.
- **Potential Impact:** Under sustained traffic or IP rotation, memory grows unboundedly; multi-instance deployments do not share rate-limit counts.
- **Recommended Fix:** Periodically prune expired keys (or use a shared Redis store in multi-instance setups).
- **Verification Status:** **Confirmed** by code inspection.

### [PERF-2] Unbounded `findMany` Queries & In-Memory Dashboard Aggregation
- **Severity:** High
- **File:** [src/controllers/orderController.ts](src/controllers/orderController.ts#L302-L309), [L442-L457](src/controllers/orderController.ts#L442-L457), [L494-L512](src/controllers/orderController.ts#L494-L512); [src/controllers/customerController.ts](src/controllers/customerController.ts#L24-L39); [src/controllers/restaurantController.ts](src/controllers/restaurantController.ts#L336-L340), [L383-L387](src/controllers/restaurantController.ts#L383-L387)
- **Root Cause:** `orderHistory`, `getRestaurantOrders`, `getDashboardStats`, `getAllRestaurants`, `getMyRestaurants`, and `getPendingRestaurants` fetch all matching rows without `take`/`skip`. `getDashboardStats` loads all today's orders, items, and addresses just to count and sum `totalAmount`.
- **Potential Impact:** High-volume restaurants/users will experience slow queries and high memory usage.
- **Recommended Fix:** Add `take`/`skip` pagination to list endpoints and use Prisma `aggregate`/`count` for `getDashboardStats` totals.
- **Verification Status:** **Confirmed** by code inspection.

### [PERF-3] `ORDER BY RANDOM()` Full-Table Sort in `getCategoryItems`
- **Severity:** Medium
- **File:** [src/controllers/customerController.ts](src/controllers/customerController.ts#L252), [L266](src/controllers/customerController.ts#L266), [L281](src/controllers/customerController.ts#L281), [L294](src/controllers/customerController.ts#L294)
- **Root Cause:** Raw SQL queries use `ORDER BY RANDOM() LIMIT 15/20`.
- **Potential Impact:** Forces PostgreSQL to sort all matching menu items on every discovery request.
- **Recommended Fix:** Replace with deterministic ordering/pagination via Prisma `findMany`.
- **Verification Status:** **Confirmed** by code inspection.

### [PERF-4] Double `protect` Middleware Execution on `/api/user/*`
- **Severity:** Low
- **File:** [src/routes/userRoutes.ts](src/routes/userRoutes.ts#L17-L28)
- **Root Cause:** `router.use(protect)` is registered at line 17, and `protect` is also passed to all 8 routes on lines 19–28.
- **Potential Impact:** Runs `jwt.verify` twice on every `/api/user/*` request.
- **Recommended Fix:** Remove the redundant per-route `protect` arguments.
- **Verification Status:** **Confirmed** by code inspection.

---

## 11. Unused Code, Dependencies & Duplicate Logic

| Item | Location | Issue | Action |
| :--- | :--- | :--- | :--- |
| `firebase-admin` (`^14.0.0`), `bcryptjs` (`^3.0.3`) | [package.json](package.json#L20), [L24](package.json#L24) | Listed in `dependencies`, never imported in `src/` | Uninstall both |
| `src/generated/prisma/*` | [src/generated/prisma/](src/generated/prisma/) | Leftover generated client not used by `@prisma/client` | Delete directory & remove `cp -r` from `build` |
| `RoleEnum`, `createCategorySchema` | [src/types/types.ts](src/types/types.ts#L4), [L70-L77](src/types/types.ts#L70-L77) | Defined, never referenced anywhere | Delete both |
| Duplicate `protect` | [src/routes/userRoutes.ts](src/routes/userRoutes.ts#L17-L28) | `protect` runs twice per request | Remove per-route `protect` |
| 4× `$queryRaw` blocks | [src/controllers/customerController.ts](src/controllers/customerController.ts#L239-L297) | Near-identical raw SQL branches in `getCategoryItems` | Collapse into one Prisma `findMany` |
| Duplicate slab validation | [src/controllers/deliveryPriceController.ts](src/controllers/deliveryPriceController.ts#L93-L240) | `addDeliverySlab` & `updateDeliverySlab` repeat `min`/`max`/`price` parsing & range checks | Extract one shared validation helper |

---

## 12. Testing Coverage & Missing Test Cases

### Observed Test Execution (`npm test`)
- **Result:** **3 suites passed, 36 tests passed** (5.78s).
- **Test Harness:** `src/tests/testHelper.ts` dispatches HTTP requests directly through Express without binding a port; all 3 suites mock `src/lib/prisma.js` via `jest.unstable_mockModule`.

### Existing Coverage
- `src/tests/auth.test.ts` (9 tests): `sendOtp` sanitization/validation, `verifyOtp` validation/profile completeness/JWT, missing `JWT_SECRET`, removed `/api/auth/updateUser`.
- `src/tests/userAddress.test.ts` (13 tests): `addAddress`, `deleteAddress` promotion, `getDefaultAddress`, `setActiveAddress`, `updateUser` phone block, `getUserProfile`, `calculate-price` address ownership, `addRestaurant` `(0,0)` coordinate guard.
- `src/tests/ordersRestaurants.test.ts` (14 tests): `/api/health`, COD order + instructions, closed restaurant guard, `verifyPayment` ownership/mismatch/HMAC, `ALLOWED_TRANSITIONS`, `orderHistory`, `getOrderDetails` 404, `deleteItem` soft-delete, `updateRestaurantApproval`, `getRestaurantMenu`, `updateAddress`.

### Missing Test Cases
1. **No live-DB integration tests** — all Prisma queries (including raw SQL in `getCategoryItems` and `$transaction` behavior) are mocked.
2. **`deliveryPriceController` (`src/controllers/deliveryPriceController.ts`)** — 0 tests for overlap detection, boundary queries (`distance = maxDistance`), or CRUD.
3. **`cancelOrder` & `attemptRefundIfPaid` (`src/controllers/orderController.ts`)** — 0 tests for Razorpay refund success (`REFUNDED`) vs failure (`REFUND_PENDING`) or cancellation guards.
4. **`markPaymentFailed` & `verifyPayment` cancelled-order race** — 0 tests.
5. **`getCustomerOrders` & `getDashboardStats`** — 0 tests for pagination bounds (`page <= 0`), `hasMore`, or revenue summation.
6. **`customerController` discovery** — 0 tests for `getAllRestaurants`, `getRestaurantById`, `searchMenu`, `getPopularItems`, `getCategoryItems`.
7. **`uploadController` & `rateLimiter`** — 0 tests (rate limiter is explicitly bypassed under `JEST_WORKER_ID`).

---

## 13. Production Readiness Assessment

**Verdict: Not ready for production.**  
While core domain modeling, JWT secret enforcement, Razorpay HMAC verification (`timingSafeEqual`), and order state transitions are well-structured, two critical blockers prevent safe deployment right now:
1. **Authentication is wide open** (`DEV_OTP` defaults to `"1234"`).
2. **TypeScript build fails** (`npm run build` exits with 5 errors due to stale Prisma client types).

Additionally, checkout atomicity/idempotency, the cancelled-order payment race, rate limiter memory/proxy behavior, and unbounded queries must be addressed before handling real customer traffic.

---

## 14. Prioritized Remediation Roadmap

### P0 — Blockers (Fix Before Any Deployment)
1. Run `npx prisma generate`, add it to `build`/`postinstall`, and remove the obsolete `cp -r src/generated dist/generated` from [package.json](package.json#L8) (`BUG-1`).
2. Replace `DEV_OTP` in [src/controllers/authController.ts](src/controllers/authController.ts#L7) with real expiring per-phone OTPs and a production guard (`SEC-1`).
3. Guard `verifyPayment` against `CANCELLED` orders (`BUG-2`) and add idempotency + transactional item re-verification to `placeOrder` (`BUG-3`).

### P1 — Reliability, Security & Correctness
4. Add `restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN")` and ownership check to `GET /api/restaurant/:id/items` (`SEC-2`).
5. Clamp `page`/`limit` in `getCustomerOrders` (`BUG-4`), round `subTotal` in `priceCalculator` (`BUG-5`), and fix `startOfToday` timezone in `getDashboardStats` (`BUG-6`).
6. Configure `trust proxy` and add TTL pruning (or Redis) to `rateLimiter.ts` (`SEC-3`, `PERF-1`).
7. Stop returning raw DB `error.message` in `400`/`500` responses (`SEC-4`).

### P2 — Performance, Cleanup & Tests
8. Add pagination to `orderHistory`/`getRestaurantOrders`/`getAllRestaurants`, use `aggregate` in `getDashboardStats` (`PERF-2`), and replace `ORDER BY RANDOM()` `$queryRaw` in `getCategoryItems` (`BUG-7`, `PERF-3`).
9. Remove unused `firebase-admin`, `bcryptjs`, `src/generated/prisma`, `RoleEnum`, `createCategorySchema`, and duplicate `protect` in `userRoutes.ts`.
10. Add tests for `deliveryPriceController`, `cancelOrder` refunds, `markPaymentFailed`, and `getCustomerOrders` bounds.

---

## 15. Audit Coverage

### Commands Run
- `npx prisma validate` → **Passed** (schema valid).
- `npm test` → **Passed** (3 suites, 36 tests, mocked Prisma).
- `npm run build` / `npx tsc --noEmit` → **Failed** (exit code 1, 5 TypeScript errors in `src/controllers/orderController.ts`).

### Files Inspected vs. Skipped

| Category | Inspected | Skipped / Notes |
| :--- | :--- | :--- |
| Root & Config | `package.json`, `tsconfig.json`, `jest.config.js`, `prisma.config.ts`, `.gitignore`, `.nvmrc`, `.env` (key names only) | `package-lock.json` (lockfile); `.env` secret values intentionally not recorded |
| Prisma | `prisma/schema.prisma`, `prisma/migrations/migration_lock.toml`, all 12 `prisma/migrations/*/migration.sql` | — |
| Entry & Routes | `src/index.ts`, `src/routes/app.ts`, `authRoutes.ts`, `userRoutes.ts`, `restaurantRoutes.ts`, `customerRoutes.ts`, `orderRoutes.ts`, `deliveryPriceSlabRoutes.ts`, `uploadRoutes.ts` | — |
| Middlewares & Lib | `src/middlewares/authMiddleware.ts`, `rateLimiter.ts`, `src/lib/authConfig.ts`, `priceCalculator.ts`, `prisma.ts` | — |
| Controllers & Types | `authController.ts`, `customerController.ts`, `deliveryPriceController.ts`, `orderController.ts`, `restaurantController.ts`, `uploadController.ts`, `userController.ts`, `src/types/definitions.ts`, `src/types/types.ts` | — |
| Tests | `src/tests/testHelper.ts`, `auth.test.ts`, `userAddress.test.ts`, `ordersRestaurants.test.ts` | — |
| Generated / Runtime | Listed `src/generated/prisma/*` | Contents of `src/generated/prisma/*` (generated artifacts); live PostgreSQL, Razorpay, and ImageKit runtime calls |
