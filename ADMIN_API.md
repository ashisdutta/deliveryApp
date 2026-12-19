# Super Admin API Documentation (`deliveryAppBackend`)

Base path: `/api/admin`

## 1. Authentication & Authorization

Every `/api/admin/*` endpoint is protected by two middlewares (`src/middlewares/authMiddleware.ts`):
1. `protect`: Verifies `Authorization: Bearer <jwt>` using `JWT_SECRET`. Returns `401` if missing, invalid, or expired.
2. `requireSuperAdmin`: Queries PostgreSQL (`User`) to verify:
   - The user account still exists (`401` if missing).
   - `tokenVersion` in the JWT matches `User.tokenVersion` in the database (`401` if revoked or stale; `POST /api/auth/logout` with a Bearer token increments `tokenVersion`).
   - `User.role === "SUPER_ADMIN"` (`403` if `CUSTOMER` or `RESTAURANT_OWNER`, preventing stale JWT permissions).

> **Production Blocker (OTP / MFA):** Mock/static OTP (`DEV_OTP`) is rejected with `503` when `NODE_ENV=production`. A real OTP provider and admin MFA integration must be configured before production deployment.

### Standard Error Format
```json
{
  "success": false,
  "message": "Human-readable error description"
}
```
- `400` — Validation or domain state-transition error
- `401` — Unauthenticated, expired, or revoked session
- `403` — Authenticated user lacks `SUPER_ADMIN` role (or owner attempted to bypass suspension/moderation)
- `404` — Resource not found
- `409` — Conflict (e.g., overlapping delivery slab)
- `500` — Unexpected internal error (no raw database error messages exposed)

### Pagination Convention
List endpoints accept `?page=1&limit=20`. `page` is clamped to `>= 1` and `limit` is clamped to `1..100`.
```json
"pagination": {
  "page": 1,
  "limit": 20,
  "total": 42,
  "totalPages": 3
}
```

---

## 2. Endpoint Inventory

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/admin/dashboard` | Platform counts, IST registration series, city distribution, recent activity |
| `GET` | `/api/admin/restaurants` | Paginated restaurant list with search, filters, sorting |
| `GET` | `/api/admin/restaurants/:id` | Full restaurant profile, owner, menu summary, status history, documents |
| `PATCH` | `/api/admin/restaurants/:id/approval` | Approve, reject, suspend, or reinstate a restaurant |
| `GET` | `/api/admin/restaurants/:id/documents` | List private verification document references |
| `PATCH` | `/api/admin/restaurants/:id/documents/:documentId/review` | Approve or reject a verification document |
| `GET` | `/api/admin/restaurants/:id/menu-items` | Inspect complete restaurant menu (including unavailable & disabled items) |
| `PATCH` | `/api/admin/menu-items/:id/moderation` | Disable or restore a menu item |
| `GET` | `/api/admin/restaurant-owners` | Read-only paginated restaurant owner directory |
| `GET` | `/api/admin/restaurant-owners/:id` | Read-only owner details & associated restaurants |
| `GET` | `/api/admin/delivery-slabs` | List delivery slabs (or `?distance=km`) |
| `POST` | `/api/admin/delivery-slabs` | Create delivery slab (with overlap check + audit log) |
| `PUT` | `/api/admin/delivery-slabs/:id` | Update delivery slab (with overlap check + audit log) |
| `DELETE` | `/api/admin/delivery-slabs/:id` | Delete delivery slab (with audit log) |
| `GET` | `/api/admin/audit-logs` | Query immutable admin audit logs |

Related owner endpoints (under `/api/restaurant`):
- `PATCH /api/restaurant/:id/resubmit` — Owner resubmits a `REJECTED` restaurant back to `PENDING`.
- `POST /api/restaurant/:id/documents` — Owner submits/resubmits a private `documentReference` (public `http(s)://` URLs are rejected).

---

## 3. Endpoint Details & Examples

### `GET /api/admin/dashboard`
Query params: `startDate`, `endDate` (`YYYY-MM-DD` in `Asia/Kolkata` or ISO-8601).
```json
{
  "success": true,
  "data": {
    "restaurants": {
      "total": 12,
      "approved": 8,
      "pending": 2,
      "rejected": 1,
      "suspended": 1,
      "openApproved": 6,
      "closedApproved": 2
    },
    "users": {
      "totalRestaurantOwners": 10,
      "totalCustomers": 150
    },
    "menuItems": {
      "total": 240,
      "available": 210,
      "moderated": 5
    },
    "recentRestaurants": [],
    "recentAdministrativeActivities": [],
    "registrationsByDate": [{ "date": "2026-12-19", "count": 2 }],
    "distributionByCity": [{ "city": "Guwahati", "count": 8 }]
  }
}
```

### `GET /api/admin/restaurants`
Query params: `page`, `limit`, `search` (restaurant name or owner name/phone), `ownerSearch`, `city`, `status` (`PENDING|APPROVED|REJECTED|SUSPENDED`), `isOpen` (`true|false`), `sortBy` (`createdAt|name`), `sortOrder` (`asc|desc`).

### `PATCH /api/admin/restaurants/:id/approval`
Approval state machine:
- `PENDING -> APPROVED` (`isVerified: true`)
- `PENDING -> REJECTED` (`reason` required, `isVerified: false`)
- `APPROVED -> SUSPENDED` (`reason` required, `isVerified: false`)
- `SUSPENDED -> APPROVED` (`isVerified: true`)
- `REJECTED -> PENDING` (via owner `PATCH /api/restaurant/:id/resubmit` only)

Request:
```json
{
  "status": "SUSPENDED",
  "reason": "Hygiene compliance review pending"
}
```
Response:
```json
{
  "success": true,
  "idempotent": false,
  "message": "Restaurant status updated to SUSPENDED",
  "data": {
    "id": "rest-uuid",
    "status": "SUSPENDED",
    "isVerified": false,
    "isOpen": true,
    "suspensionReason": "Hygiene compliance review pending"
  }
}
```

### `GET /api/admin/restaurants/:id/menu-items`
Query params: `page`, `limit`, `search`, `category` (`ItemCategory`), `isVeg` (`true|false`), `isAvailable` (`true|false`), `moderationStatus` (`ACTIVE|DISABLED`), `sortBy` (`price|createdAt`), `sortOrder` (`asc|desc`).

### `PATCH /api/admin/menu-items/:id/moderation`
Request (`DISABLE` requires `reason`; `RESTORE` does not alter owner `isAvailable`):
```json
{
  "action": "DISABLE",
  "reason": "Misleading item description"
}
```

### `GET /api/admin/audit-logs`
Query params: `page`, `limit`, `adminId`, `action`, `resourceType`, `resourceId`, `startDate`, `endDate`.
Audit logs are immutable (no create/update/delete routes exist).

---

## 4. Environment & Testing

Required `.env` variables:
- `DATABASE_URL` — PostgreSQL connection string
- `JWT_SECRET` — Strong JWT signing secret
- `CORS_ORIGIN` — Comma-separated allowed origins in production (e.g. `https://admin.example.com`)
- `NODE_ENV` — Set to `production` in production deployments

Run checks & tests:
```bash
npx prisma validate
npm run build
npm test
```
