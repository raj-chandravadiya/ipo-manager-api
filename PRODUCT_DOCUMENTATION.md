# IPO Manager — Complete Product Detail Document & Backend API Specification

> **System Version:** 1.0.0  
> **Environment:** Node.js 24 / Express / TypeScript / PostgreSQL (Sequelize ORM) / Joi & Celebrate  
> **Base URL:** `/api/v1`  
> **Generated Date:** October 2026  
> **Status:** Production-Ready

---

## Table of Contents
1. [Executive Summary & System Overview](#1-executive-summary--system-overview)
2. [Global Architecture & Security Standards](#2-global-architecture--security-standards)
3. [Master Data & Lookup Subsystem](#3-master-data--lookup-subsystem)
4. [Authentication & User Management](#4-authentication--user-management)
5. [Demat Account Management Subsystem](#5-demat-account-management-subsystem)
6. [Funding Sources & Payment Methods](#6-funding-sources--payment-methods)
7. [IPO Master Management](#7-ipo-master-management)
8. [IPO Application & Bidding Management](#8-ipo-application--bidding-management)
9. [Post-Bidding Lifecycle & Financial Profit Engine](#9-post-bidding-lifecycle--financial-profit-engine)
10. [Multi-Registrar Live Allotment Verification Engine](#10-multi-registrar-live-allotment-verification-engine)
11. [Portfolio Analytics & Dashboard Subsystem](#11-portfolio-analytics--dashboard-subsystem)
12. [Complete Backend API Reference](#12-complete-backend-api-reference)
    - [12.1 System & Health](#121-system--health)
    - [12.2 Authentication & User Profile](#122-authentication--user-profile)
    - [12.3 Master Lookups](#123-master-lookups)
    - [12.4 IPO Management (Public / User)](#124-ipo-management-public--user)
    - [12.5 IPO Management (Admin)](#125-ipo-management-admin)
    - [12.6 Demat Accounts](#126-demat-accounts)
    - [12.7 Funding Sources](#127-funding-sources)
    - [12.8 IPO Applications & Bidding](#128-ipo-applications--bidding)
    - [12.9 Post-Bidding Lifecycle & Profit Engine](#129-post-bidding-lifecycle--profit-engine)
    - [12.10 Allotment Verification Subsystem](#1210-allotment-verification-subsystem)
    - [12.11 Dashboard & Analytics](#1211-dashboard--analytics)
13. [Error Code Reference & HTTP Status Standards](#13-error-code-reference--http-status-standards)

---

## 1. Executive Summary & System Overview

**IPO Manager** is an enterprise-grade backend system designed to manage the entire lifecycle of Initial Public Offering (IPO) applications across multiple Demat accounts, funding sources, and investor categories (Retail, Small HNI, Big HNI, Shareholder).

### Core Capabilities:
1. **Multi-Account & Multi-Investor Portfolio Tracking:** Manage bids across self (`OWN`), family/friends (`FAMILY_FRIEND`), and third-party contacts (`THIRD_PARTY`).
2. **Real-Time Market Tracking:** Tracks live Main Board and SME IPO details, Grey Market Premium (GMP), price bands, dates, registrars, and multi-tier subscription breakups (By Share and By Application).
3. **Automated Quota Limits & Calculations:** Enforces SEBI category investment limits (Retail $\le$ ₹2,00,000; SHNI > ₹2,00,000 and $\le$ ₹10,00,000; BHNI > ₹10,00,000) and automatically calculates lot sizes, applied shares, and capital requirements.
4. **Post-Bidding & Profit Engine:** Automatically tracks allotment results, calculates refund amounts, records share sales, computes investor commissions, net profit, and ROI (Return on Investment), and tracks settlement statuses.
5. **Direct Registrar Allotment Verification:** Direct headless integration with major registrars (**KFintech**, **MUFG / Link Intime**, and **Bigshare Services**) to automatically detect when allotment is announced, query allotment status by PAN, sum multi-applications, and cache results in PostgreSQL.

---

## 2. Global Architecture & Security Standards

### 2.1 Technology Stack
- **Runtime:** Node.js 24 LTS
- **Language:** TypeScript 5.x (Strict mode, ES Modules)
- **Framework:** Express.js 4.x
- **Database:** PostgreSQL with Sequelize ORM 6.x
- **Validation:** Celebrate / Joi
- **Security:** Helmet, CORS, Bcryptjs (12 salt rounds), JSON Web Tokens (JWT)
- **Scraping & Parsing:** Axios with CookieJar / Cheerio / XML2JS
- **Testing:** Jest, Supertest, TS-Jest (154 automated unit & integration tests across 22 suites)

### 2.2 Global Response Contract

All API responses adhere strictly to standardized JSON payloads:

#### Success Response Envelope (`HTTP 200 / 201`):
```json
{
  "success": true,
  "data": { ... },
  "message": "Operation successful"
}
```

#### Error Response Envelope (`HTTP 400 / 401 / 403 / 404 / 409 / 500`):
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE_STRING",
    "message": "Human-readable error explanation",
    "details": []
  }
}
```

### 2.3 Authentication & Authorization
- **Bearer Token:** Protected routes require an `Authorization: Bearer <JWT_TOKEN>` header.
- **Token Payload:** Contains `id` (User ID), `email`, `name`, `role` (`USER` | `ADMIN`), and `roleId`.
- **Role Enforcement:** Route-level middleware (`requireRole('ADMIN')`) guarantees that only users with the `ADMIN` role can access administrative and sync trigger endpoints.

---

## 3. Master Data & Lookup Subsystem

To eliminate hardcoded magic strings and provide referential integrity across the system, all domain enums are centralized in the `lookups` and `lookup_details` tables. The lookup service implements in-memory caching with a startup warmup routine (`lookupService.warmupCache()`).

| Lookup Category (`code`) | Purpose | Detail Options (`code`) |
| :--- | :--- | :--- |
| `USER_ROLES` | Access control levels | `USER`, `ADMIN` |
| `IPO_TYPE` | Market classification | `MAIN_BOARD`, `SME` |
| `IPO_STATUS` | IPO lifecycle stages | `UPCOMING`, `OPEN`, `CLOSED`, `ALLOTTED`, `LISTED` |
| `ACCOUNT_HOLDER_TYPE` | Demat account ownership | `OWN`, `FAMILY_FRIEND`, `THIRD_PARTY` |
| `FUNDING_SOURCE_TYPE` | Investor bank source type | `EXISTING_INVESTOR`, `OTHER_INVESTOR` |
| `BANK` | Banking institutions | `HDFC`, `SBI`, `ICICI`, `AXIS`, `KOTAK`, `PNB`, `BOB`, `OTHER` |
| `FUNDING_METHOD` | Payment mechanism | `UPI`, `NETBANKING` |
| `APPLICATION_TYPE` | Bidding workflow | `NORMAL`, `THIRD_PARTY` |
| `APPLICATION_CATEGORY` | Quota allocation rules | `RETAIL`, `SHNI`, `BHNI`, `SHAREHOLDER` |
| `APPLICATION_STATUS` | Bid allotment state | `PENDING`, `ALLOTTED`, `PARTIALLY_ALLOTTED`, `NOT_ALLOTTED` |
| `REFUND_STATUS` | Capital unblock state | `NOT_APPLICABLE`, `PENDING`, `RECEIVED` |
| `SETTLEMENT_STATUS` | Financial settlement state | `NOT_REQUIRED`, `PENDING`, `SETTLED` |
| `SUBSCRIPTION_TYPE` | Measurement units | `BY_SHARE`, `BY_APPLICATION` |
| `SUBSCRIPTION_CATEGORY`| Investor categories | `QIB`, `HNI`, `HNI_10_PLUS`, `HNI_2_TO_10`, `RETAIL`, `EMPLOYEE`, `SHAREHOLDER` |

---

## 4. Authentication & User Management

### 4.1 Features
- **User Registration:** Creates a user account with hashed password (bcrypt 12 rounds), unique email, unique Indian mobile number, and unique 10-character Indian PAN number. Default role assigned is `USER`.
- **User Login:** Validates credentials against active accounts. Returns user profile and a signed JWT token valid for 7 days (or configured `JWT_EXPIRES_IN`).
- **Profile Self-Inspection (`/me`):** Returns authenticated profile with masked PAN (e.g. `ABCDE****F`).

---

## 5. Demat Account Management Subsystem

### 5.1 Account Holder Types & Business Rules
1. **`OWN` (Self / Primary User):**
   - Strictly inherits the authenticated user's name, PAN, and mobile number.
   - Enforces a unique constraint: a user can only have **one** `OWN` account.
2. **`FAMILY_FRIEND`:**
   - For managing bids of family members or friends.
   - Requires explicit `holderName`, valid Indian `panNumber`, and 10-digit Indian `mobileNumber`.
   - Cannot duplicate a PAN already registered under the same user profile.
3. **`THIRD_PARTY`:**
   - For managing external contacts where bidding is executed on their behalf.
   - Requires `holderName` and `mobileNumber`.
   - **Privacy Rule:** Strictly sets `panNumber` to `null` to avoid storing unverified third-party tax IDs.
4. **Deletion Protection:** A Demat account cannot be deleted if active IPO applications or linked funding sources exist.

---

## 6. Funding Sources & Payment Methods

### 6.1 Payment Methods & Display Labels
Investors fund bids via **UPI Autopay** or **Net Banking (ASBA)**. Funding sources are linked to either an existing Demat account or an external investor.

- **`EXISTING_INVESTOR`:** Inherits `investorName` directly from a verified `dematAccountId` belonging to the user.
- **`OTHER_INVESTOR`:** Accepts explicit `investorName` for external third parties providing bank capital.
- **Payment Method Validation:**
  - `UPI`: Requires valid UPI ID pattern (`user@bank`).
  - `NETBANKING`: Requires exactly 4 numeric digits for `accountLastFour`.
- **Display Label Auto-Formatting:**
  - UPI: `NAME-BANK-upiId` (e.g., `RAJESH_SHARMA-HDFC-rajesh@okhdfcbank`)
  - Net Banking: `NAME-BANK-NETBANKING-1234` (e.g., `RAJESH_SHARMA-SBI-NETBANKING-4321`)
- **Deletion Protection:** Cannot delete a funding source if active IPO applications are linked to it.

---

## 7. IPO Master Management

### 7.1 Data Storage & Model Attributes
- **General Details:** Company Name, Symbol, IPO Type (`MAIN_BOARD` / `SME`), Status (`UPCOMING`, `OPEN`, `CLOSED`, `ALLOTTED`, `LISTED`).
- **Price Band & Sizes:** Minimum Floor Price (`minPrice`), Maximum Cap Price (`maxPrice`), Lot Size (`lotSize`), Issue Size in Crores (`issueSize`).
- **Financial Metrics:**
  - `gmpPrice`: Grey Market Premium in ₹.
  - `gmpPercentage`: `(gmpPrice / maxPrice) * 100`.
  - `listingPrice`: Opening debut price per share on exchange.
  - `listingPercentage`: `((listingPrice - maxPrice) / maxPrice) * 100`.
  - `currentPrice`: Current live rate (CMP/LTP) per share.
  - `currentPercentage`: `((currentPrice - maxPrice) / maxPrice) * 100`.
- **Dates:** Open Date, Close Date, Allotment Date, Listing Date.
- **Registrar Info:** Registrar Name, Official Verification URL, Allotment Declared Flag (`isAllotmentDeclared`), Declared Timestamp (`allotmentDeclaredAt`).
- **Subscription Breakup (`ipo_subscription_details`):** Stores breakdown by category (`QIB`, `HNI`, `RETAIL`, etc.) across both `BY_SHARE` and `BY_APPLICATION` dimensions.

---

## 8. IPO Application & Bidding Management

### 8.1 Quota Categories & SEBI Limit Enforcement
Applications enforce mandatory investment ceiling rules:
- **`RETAIL`:** Total applied amount must **not exceed ₹2,00,000**.
- **`SHNI` (Small HNI / sHNI):** Total applied amount must be **greater than ₹2,00,000 and up to ₹10,00,000**.
- **`BHNI` (Big HNI / bHNI):** Total applied amount must be **greater than ₹10,00,000**.
- **`SHAREHOLDER`:** For eligible shareholder quota applications.

### 8.2 Application Creation Rules
- Automatically computes:
  $$\text{Shares Applied} = \text{Lots Applied} \times \text{IPO Lot Size}$$
  $$\text{Applied Amount} = \text{Shares Applied} \times \text{IPO Max Price}$$
- Prevents bidding on `CLOSED`, `ALLOTTED`, or `LISTED` IPOs.
- Enforces **One Demat Account Per IPO**: duplicate applications for the same Demat account and IPO are rejected.
- Captures fixed commission rate snapshot (`commissionRate`) for profit-sharing arrangements.
- Automatically establishes initial statuses: `APPLICATION_STATUS = PENDING`, `REFUND_STATUS = NOT_APPLICABLE`, `SETTLEMENT_STATUS = PENDING` (for Third-Party bids) or `NOT_REQUIRED` (for Normal bids).

### 8.3 Bulk Application Creation
- Allows submitting bids for multiple Demat accounts in a single atomic database transaction (`POST /api/v1/applications/bulk`).
- Applies default lot size, category, and commission rate, while permitting per-item overrides.
- Validates that no duplicate Demat accounts exist within the same batch.

---

## 9. Post-Bidding Lifecycle & Financial Profit Engine

```
[ Bidding: PENDING ] 
        │
        ├──> [ ALLOTTED ] ──────────> [ RECORD SALE ] ───> [ SETTLEMENT ]
        │         └── Refund: NOT_APPLICABLE
        │
        ├──> [ PARTIALLY_ALLOTTED ] ─> [ RECORD SALE ] ───> [ SETTLEMENT ]
        │         └── Refund: PENDING ──> [ REFUND RECEIVED ]
        │
        └──> [ NOT_ALLOTTED ] ───────> [ REFUND RECEIVED ]
                  └── Refund: PENDING (Full)
```

### 9.1 Allotment Recording (`recordAllotment` & `batchRecordAllotment`)
- **`ALLOTTED`:** Allotted shares equal applied shares (or custom partial). `allottedAmount = sharesAllotted * maxPrice`. `refundAmount = appliedAmount - allottedAmount`.
- **`PARTIALLY_ALLOTTED`:** Sets allotted shares, computes allotted amount, sets remaining as `refundAmount` with `REFUND_STATUS = PENDING`.
- **`NOT_ALLOTTED`:** `sharesAllotted = 0`, `allottedAmount = 0`, `refundAmount = appliedAmount`, `REFUND_STATUS = PENDING`, `SETTLEMENT_STATUS = NOT_REQUIRED`.

### 9.2 Refund Tracking (`recordRefund`)
- Marks pending refunds as `RECEIVED` when capital is unblocked by the bank.

### 9.3 Share Sale & Financial Calculations (`recordSale`)
When shares are sold, the system computes:
$$\text{Gross Revenue} = \text{Shares Allotted} \times \text{Sale Price}$$
$$\text{Gross Profit} = \text{Gross Revenue} - \text{Allotted Amount}$$
$$\text{Commission Amount} = \begin{cases} \dfrac{\text{Gross Profit} \times \text{Commission Rate}}{100} & \text{if Gross Profit} > 0 \\ 0 & \text{otherwise} \end{cases}$$
$$\text{Net Profit} = \text{Gross Profit} - \text{Commission Amount}$$
$$\text{ROI \%} = \left(\dfrac{\text{Net Profit}}{\text{Allotted Amount}}\right) \times 100$$

### 9.4 Settlement Management (`updateSettlement`)
- Tracks financial settlements between account owners and external investors (`PENDING` $\rightarrow$ `SETTLED`).

---

## 10. Multi-Registrar Live Allotment Verification Engine

The system features direct web-automation integrations with India's primary registrars via `RegistrarFactory`:

```
                 ┌────────────────────────────────┐
                 │        RegistrarFactory        │
                 └───────────────┬────────────────┘
         ┌───────────────────────┼───────────────────────┐
         ▼                       ▼                       ▼
  KFintechProvider          MufgProvider          BigshareProvider
(ipostatus.kfintech.com)  (in.mpms.mufg.com)    (bigshareonline.com)
```

### 10.1 Key Engine Features
1. **Registrar Identification:** Resolves registrar by name or portal URL (`KFINTECH`, `MUFG` / Link Intime, `BIGSHARE`).
2. **Two-Tier Smart Caching:**
   - **Tier 1 (Database Cache):** Queries `allotment_checks` table by `(ipo_id, pan_number)`. If previously verified as `ALLOTTED`, `NOT_ALLOTTED`, or `NOT_FOUND`, returns cached response in **< 15ms** without contacting the registrar.
   - **Tier 2 (Live Registrar Query):** If not cached, executes direct HTTP/XML requests to the registrar portal.
3. **Multi-Application Aggregation:** If a PAN holds multiple bids (e.g. Retail + Shareholder quota), sums applied and allotted shares across all application records.
4. **Data Sanitization:** Cleans invalid application numbers (e.g. `0`, `-`, or PAN placeholders) and maps applicant names accurately (e.g. from XML `<NAME1>` tags).
5. **Persistent Cache (`NOT_FOUND` Included):** Stores `NOT_FOUND` responses so repeated lookups for non-applicant PANs do not bombard registrar servers.

---

## 11. Portfolio Analytics & Dashboard Subsystem

Provides comprehensive high-performance financial metrics:
- **Portfolio Summary (`/api/v1/dashboard/summary`):** Total applications, status breakdown, total applied capital, actual funded capital, total allotted capital, total refund amounts (received vs pending), gross revenue, gross profit, total commissions earned, total net profit, and overall ROI percentage.
- **Breakdown by IPO (`/api/v1/dashboard/by-ipo`):** Groups financial performance by each IPO.
- **Breakdown by Demat Account (`/api/v1/dashboard/by-demat`):** Groups metrics by Demat account holder.

---

## 12. Complete Backend API Reference

### 12.1 System & Health

#### `GET /api/v1/health`
- **Purpose:** System liveness and health status verification.
- **Access:** Public (No authentication required).
- **Request:** None.
- **Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "status": "UP",
    "uptime": 1245.82,
    "timestamp": "2026-10-05T15:30:00.000Z",
    "environment": "production"
  },
  "message": "IPO Management System API is healthy"
}
```

---

### 12.2 Authentication & User Profile

#### `POST /api/v1/auth/register`
- **Purpose:** Register a new standard user account.
- **Access:** Public.
- **Validation Rules (`req.body`):**
  - `name`: string, required, min 2, max 100.
  - `email`: string, required, valid email format, max 255.
  - `password`: string, required, min 8, max 64, must contain at least 1 letter and 1 digit (`/^(?=.*[A-Za-z])(?=.*\d)/`).
  - `panNumber`: string, required, 10 characters, valid Indian PAN format (`/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/`).
  - `mobileNumber`: string, required, 10-digit Indian mobile starting with 6-9 (`/^[6-9]\d{9}$/`).
- **Request Body Example:**
```json
{
  "name": "Rajesh Kumar",
  "email": "rajesh@example.com",
  "password": "Password123",
  "panNumber": "ABCDE1234F",
  "mobileNumber": "9876543210"
}
```
- **Response Body (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": 2,
      "name": "Rajesh Kumar",
      "email": "rajesh@example.com",
      "role": "USER",
      "mobileNumber": "9876543210",
      "maskedPan": "ABCDE****F",
      "isActive": true,
      "createdAt": "2026-10-05T15:30:00.000Z"
    },
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  },
  "message": "User registered successfully"
}
```
- **Business Logic:** Checks for unique email, mobile, and PAN. Automatically resolves role ID for `USER`. Hashes password with bcrypt (12 rounds). Automatically generates JWT.

---

#### `POST /api/v1/auth/login`
- **Purpose:** Authenticate user and issue JWT token.
- **Access:** Public.
- **Validation Rules (`req.body`):**
  - `email`: string, required, valid email.
  - `password`: string, required.
- **Request Body Example:**
```json
{
  "email": "rajesh@example.com",
  "password": "Password123"
}
```
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": 2,
      "name": "Rajesh Kumar",
      "email": "rajesh@example.com",
      "role": "USER",
      "mobileNumber": "9876543210",
      "maskedPan": "ABCDE****F",
      "isActive": true,
      "createdAt": "2026-10-05T15:30:00.000Z"
    },
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  },
  "message": "Login successful"
}
```

---

#### `GET /api/v1/auth/me`
- **Purpose:** Retrieve profile of currently authenticated user.
- **Access:** Authenticated (`Bearer <JWT>`).
- **Request:** None.
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "id": 2,
    "name": "Rajesh Kumar",
    "email": "rajesh@example.com",
    "role": "USER",
    "mobileNumber": "9876543210",
    "maskedPan": "ABCDE****F",
    "isActive": true,
    "createdAt": "2026-10-05T15:30:00.000Z"
  },
  "message": "Authenticated user profile retrieved"
}
```

---

### 12.3 Master Lookups

#### `GET /api/v1/lookups`
- **Purpose:** List all master lookup categories with their active options.
- **Access:** Public.
- **Response Body (`200 OK`):** Returns an array of lookup categories containing nested `details`.

#### `GET /api/v1/lookups/:code`
- **Purpose:** Get a specific lookup category by its code (e.g. `IPO_STATUS`).
- **Access:** Public.
- **Route Params:** `code` (uppercase alphanumeric string with underscores).

#### `GET /api/v1/lookups/:code/details`
- **Purpose:** Get active options for a specific lookup category.
- **Access:** Public.
- **Route Params:** `code` (e.g. `BANK`, `APPLICATION_CATEGORY`).

---

### 12.4 IPO Management (Public / User)

#### `GET /api/v1/ipos`
- **Purpose:** List and filter IPOs with pagination and subscription details.
- **Access:** Public.
- **Query Parameters (`req.query`):**
  - `status`: optional (`UPCOMING`, `OPEN`, `CLOSED`, `ALLOTTED`, `LISTED`).
  - `ipoType`: optional (`MAIN_BOARD`, `SME`).
  - `search`: optional string (filters by company name or symbol).
  - `page`: optional integer, default `1`.
  - `limit`: optional integer, min 1, max 100, default `20`.
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "ipos": [
      {
        "id": 1,
        "companyName": "SS Retail Limited",
        "symbol": "SSRETAIL",
        "minPrice": 140.00,
        "maxPrice": 150.00,
        "lotSize": 100,
        "issueSize": 450.00,
        "gmpPrice": 35.00,
        "gmpPercentage": 23.33,
        "listingPrice": null,
        "listingPercentage": null,
        "currentPrice": null,
        "currentPercentage": null,
        "openDate": "2026-10-01",
        "closeDate": "2026-10-04",
        "allotmentDate": "2026-10-05",
        "listingDate": "2026-10-08",
        "registrar": "Kfin Technologies Limited",
        "registrarUrl": "https://ipostatus.kfintech.com/",
        "isAllotmentDeclared": true,
        "allotmentDeclaredAt": "2026-10-05T14:30:00.000Z",
        "ipoType": { "id": 1, "code": "MAIN_BOARD", "displayName": "Main Board" },
        "status": { "id": 4, "code": "ALLOTTED", "displayName": "Allotted" },
        "subscriptions": [
          {
            "id": 1,
            "offeredUnits": 500000,
            "appliedUnits": 2500000,
            "subscriptionTimes": 5.00,
            "subscriptionType": { "code": "BY_SHARE" },
            "category": { "code": "RETAIL" }
          }
        ]
      }
    ],
    "total": 1,
    "page": 1,
    "totalPages": 1
  },
  "message": "IPOs retrieved successfully"
}
```

---

#### `GET /api/v1/ipos/:id`
- **Purpose:** Retrieve comprehensive details of a single IPO by ID.
- **Access:** Public.
- **Route Params:** `id` (positive integer).
- **Response Body (`200 OK`):** Returns single IPO record with all pricing, subscription breakdown, and registrar data.

---

### 12.5 IPO Management (Admin)

#### `POST /api/v1/admin/ipos`
- **Purpose:** Manually create a new IPO record.
- **Access:** Admin only (`Bearer <JWT>`, role: `ADMIN`).
- **Validation Rules (`req.body`):**
  - `companyName`: string, required, max 255.
  - `symbol`: string, optional, uppercase, max 50.
  - `ipoTypeCode`: string, required (`MAIN_BOARD` | `SME`).
  - `statusCode`: string, required (`UPCOMING`, `OPEN`, `CLOSED`, `ALLOTTED`, `LISTED`).
  - `minPrice`: number, required, positive, max 2 decimals.
  - `maxPrice`: number, required, positive, max 2 decimals.
  - `lotSize`: integer, required, min 1.
  - `issueSize`: number, optional, positive.
  - `gmpPrice`: number, optional, default `0`.
  - `gmpPercentage`: number, optional (auto-computed as `(gmpPrice / maxPrice) * 100` if omitted).
  - `listingPrice`: number, optional, positive.
  - `listingPercentage`: number, optional (auto-computed relative to `maxPrice` if omitted).
  - `currentPrice`: number, optional, positive.
  - `currentPercentage`: number, optional (auto-computed relative to `maxPrice` if omitted).
  - `openDate`: string, required, ISO date (`YYYY-MM-DD`).
  - `closeDate`: string, required, ISO date (`YYYY-MM-DD`).
  - `allotmentDate`: string, optional, ISO date.
  - `listingDate`: string, optional, ISO date.
  - `leadManagers`: string, optional.
  - `registrar`: string, optional.
  - `registrarUrl`: string, optional, valid URI.
- **Response Body (`201 Created`):** Returns the created IPO record with `isManualCreation: true`.

---

#### `PATCH /api/v1/admin/ipos/:id`
- **Purpose:** Update existing IPO details.
- **Access:** Admin only.
- **Route Params:** `id` (positive integer).
- **Request Body:** Partial object containing any of the fields from create IPO.
- **Business Logic:** Automatically recalculates `gmpPercentage`, `listingPercentage`, and `currentPercentage` against `maxPrice`.

---

#### `DELETE /api/v1/admin/ipos/:id`
- **Purpose:** Delete an IPO record.
- **Access:** Admin only.
- **Route Params:** `id` (positive integer).
- **Business Logic:** Safeguard check blocks deletion (`400 Bad Request`, `CANNOT_DELETE_ACTIVE_IPO`) if any user applications exist against the IPO.

---

#### `POST /api/v1/admin/ipos/:id/check-allotment-declared`
- **Purpose:** Admin on-demand trigger to verify whether registrar has announced allotment for a specific IPO.
- **Access:** Admin only.
- **Route Params:** `id` (positive integer).
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "ipoId": 1,
    "companyName": "SS Retail Limited",
    "registrar": "Kfin Technologies Limited",
    "isAllotmentDeclared": true,
    "allotmentDeclaredAt": "2026-10-05T15:40:00.000Z",
    "checkedAt": "2026-10-05T15:40:00.000Z",
    "message": "Allotment has been officially announced on KFINTECH."
  },
  "message": "Allotment declaration verified"
}
```

---

### 12.6 Demat Accounts

#### `GET /api/v1/demat-accounts`
- **Purpose:** List all Demat accounts owned by authenticated user.
- **Access:** Authenticated.
- **Query Params:** `holderType` optional (`OWN`, `FAMILY_FRIEND`, `THIRD_PARTY`).
- **Response Body (`200 OK`):** Array of Demat accounts with associated `holderType`.

---

#### `POST /api/v1/demat-accounts`
- **Purpose:** Add a new Demat account profile.
- **Access:** Authenticated.
- **Validation Rules (`req.body`):**
  - `holderTypeCode`: string, required (`OWN` | `FAMILY_FRIEND` | `THIRD_PARTY`).
  - `holderName`: string, required if `FAMILY_FRIEND` or `THIRD_PARTY`, min 2, max 150. Optional for `OWN` (auto-populated).
  - `panNumber`: string, required if `FAMILY_FRIEND`, must match PAN format. Optional for `OWN` (auto-populated). Ignored/null for `THIRD_PARTY`.
  - `mobileNumber`: string, required if `FAMILY_FRIEND` or `THIRD_PARTY`, 10-digit format. Optional for `OWN` (auto-populated).
- **Request Body Example (`FAMILY_FRIEND`):**
```json
{
  "holderTypeCode": "FAMILY_FRIEND",
  "holderName": "Pooja Sharma",
  "panNumber": "ABCPS1234D",
  "mobileNumber": "9812345678"
}
```
- **Response Body (`201 Created`):** Returns created Demat account.
- **Business Rules:**
  - `OWN`: Enforces max 1 account per user. Auto-populates from user profile.
  - `FAMILY_FRIEND`: Enforces unique PAN per user.
  - `THIRD_PARTY`: Strictly stores `panNumber` as `null`.

---

#### `GET /api/v1/demat-accounts/:id`
- **Purpose:** Get single Demat account by ID.
- **Access:** Authenticated (Owner only).
- **Route Params:** `id` (positive integer).

---

#### `PATCH /api/v1/demat-accounts/:id`
- **Purpose:** Update Demat account holder name, PAN, or mobile number.
- **Access:** Authenticated (Owner only).
- **Route Params:** `id` (positive integer).
- **Request Body:** Partial object containing `holderName`, `panNumber`, or `mobileNumber`.

---

#### `DELETE /api/v1/demat-accounts/:id`
- **Purpose:** Delete a Demat account profile.
- **Access:** Authenticated (Owner only).
- **Route Params:** `id` (positive integer).
- **Business Logic:** Blocked if any IPO applications or funding sources are linked to the Demat account (`400 Bad Request`).

---

### 12.7 Funding Sources

#### `GET /api/v1/funding-sources`
- **Purpose:** List all funding sources/payment methods owned by user.
- **Access:** Authenticated.
- **Query Params:** `sourceType`, `bank`, `fundingMethod`.
- **Response Body (`200 OK`):** Array of funding sources with formatted `displayLabel`.

---

#### `POST /api/v1/funding-sources`
- **Purpose:** Create a new funding source.
- **Access:** Authenticated.
- **Validation Rules (`req.body`):**
  - `sourceTypeCode`: string, required (`EXISTING_INVESTOR` | `OTHER_INVESTOR`).
  - `dematAccountId`: integer, required if `sourceTypeCode === 'EXISTING_INVESTOR'`.
  - `investorName`: string, required if `sourceTypeCode === 'OTHER_INVESTOR'`, min 2, max 150.
  - `bankCode`: string, required (`HDFC`, `SBI`, `ICICI`, `AXIS`, `KOTAK`, `PNB`, `BOB`, `OTHER`).
  - `fundingMethodCode`: string, required (`UPI` | `NETBANKING`).
  - `upiId`: string, required if `fundingMethodCode === 'UPI'`.
  - `accountLastFour`: string, required if `fundingMethodCode === 'NETBANKING'`, exactly 4 digits.
- **Request Body Example:**
```json
{
  "sourceTypeCode": "EXISTING_INVESTOR",
  "dematAccountId": 1,
  "bankCode": "HDFC",
  "fundingMethodCode": "UPI",
  "upiId": "rajesh@okhdfcbank"
}
```
- **Response Body (`201 Created`):** Returns funding source with auto-generated `displayLabel` (e.g. `RAJESH_KUMAR-HDFC-rajesh@okhdfcbank`).

---

#### `GET /api/v1/funding-sources/:id`
- **Purpose:** Get single funding source by ID.
- **Access:** Authenticated (Owner only).

---

#### `PATCH /api/v1/funding-sources/:id`
- **Purpose:** Update funding source bank, method, UPI ID, or account last four.
- **Access:** Authenticated (Owner only).
- **Business Logic:** Re-generates `displayLabel` upon update.

---

#### `DELETE /api/v1/funding-sources/:id`
- **Purpose:** Delete a funding source.
- **Access:** Authenticated (Owner only).
- **Business Logic:** Blocked if any IPO applications are linked to this funding source.

---

### 12.8 IPO Applications & Bidding

#### `GET /api/v1/applications`
- **Purpose:** List user's IPO applications with multi-tier filtering.
- **Access:** Authenticated.
- **Query Params:**
  - `ipoId`: integer, optional.
  - `dematAccountId`: integer, optional.
  - `fundingSourceId`: integer, optional.
  - `status`: string, optional (`PENDING`, `ALLOTTED`, `PARTIALLY_ALLOTTED`, `NOT_ALLOTTED`).
  - `applicationType`: string, optional (`NORMAL`, `THIRD_PARTY`).
  - `category`: string, optional (`RETAIL`, `SHNI`, `BHNI`, `SHAREHOLDER`).
  - `page`: integer, default `1`.
  - `limit`: integer, default `50`.
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "applications": [
      {
        "id": 1,
        "lotsApplied": 1,
        "sharesApplied": 100,
        "appliedAmount": 15000.00,
        "actualFundedAmount": 15000.00,
        "commissionRate": 10.00,
        "sharesAllotted": 0,
        "allottedAmount": 0.00,
        "refundAmount": 0.00,
        "salePrice": null,
        "saleDate": null,
        "ipo": { "id": 1, "companyName": "SS Retail Limited", "maxPrice": 150.00, "lotSize": 100 },
        "dematAccount": { "id": 1, "holderName": "Rajesh Kumar", "panNumber": "ABCDE1234F" },
        "fundingSource": { "id": 1, "displayLabel": "RAJESH_KUMAR-HDFC-rajesh@okhdfcbank" },
        "applicationType": { "code": "NORMAL" },
        "category": { "code": "RETAIL" },
        "status": { "code": "PENDING" },
        "refundStatus": { "code": "NOT_APPLICABLE" },
        "settlementStatus": { "code": "NOT_REQUIRED" }
      }
    ],
    "total": 1,
    "page": 1,
    "totalPages": 1
  },
  "message": "Applications retrieved successfully"
}
```

---

#### `POST /api/v1/applications`
- **Purpose:** Submit a single IPO application.
- **Access:** Authenticated.
- **Validation Rules (`req.body`):**
  - `ipoId`: integer, required.
  - `dematAccountId`: integer, required.
  - `fundingSourceId`: integer, required.
  - `applicationTypeCode`: string, required (`NORMAL` | `THIRD_PARTY`).
  - `categoryCode`: string, required (`RETAIL`, `SHNI`, `BHNI`, `SHAREHOLDER`).
  - `lotsApplied`: integer, min 1, default `1`.
  - `actualFundedAmount`: number, optional (defaults to `appliedAmount`).
  - `commissionRate`: number, min 0, max 100, default `0.0`.
  - `identifierType`: string, optional (e.g. `APPLICATION_NO`).
  - `identifierValue`: string, optional.
- **Request Body Example:**
```json
{
  "ipoId": 1,
  "dematAccountId": 1,
  "fundingSourceId": 1,
  "applicationTypeCode": "NORMAL",
  "categoryCode": "RETAIL",
  "lotsApplied": 1,
  "commissionRate": 0
}
```
- **Response Body (`201 Created`):** Returns full created application.
- **Business Logic:**
  - Validates IPO is not `CLOSED`, `ALLOTTED`, or `LISTED`.
  - Enforces quota category limits (`RETAIL <= 200000`, `SHNI 200001-1000000`, `BHNI > 1000000`).
  - Prevents duplicate applications for the same Demat account and IPO.

---

#### `POST /api/v1/applications/bulk`
- **Purpose:** Submit multiple applications across Demat accounts in a single atomic database transaction.
- **Access:** Authenticated.
- **Validation Rules (`req.body`):**
  - `ipoId`: integer, required.
  - `fundingSourceId`: integer, required.
  - `applicationTypeCode`: string, default `THIRD_PARTY`.
  - `defaultCategoryCode`: string, default `RETAIL`.
  - `defaultLotsApplied`: integer, min 1, default `1`.
  - `defaultCommissionRate`: number, min 0, max 100, default `0.0`.
  - `applications`: array of objects (min 1 required):
    - `dematAccountId`: integer, required.
    - `lotsApplied`: integer, optional.
    - `categoryCode`: string, optional.
    - `commissionRate`: number, optional.
    - `identifierType`: string, optional.
    - `identifierValue`: string, optional.
- **Request Body Example:**
```json
{
  "ipoId": 1,
  "fundingSourceId": 1,
  "applicationTypeCode": "THIRD_PARTY",
  "defaultCategoryCode": "RETAIL",
  "defaultLotsApplied": 1,
  "defaultCommissionRate": 15.0,
  "applications": [
    { "dematAccountId": 2 },
    { "dematAccountId": 3, "lotsApplied": 2 }
  ]
}
```
- **Response Body (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "totalCreated": 2,
    "applications": [ ... ]
  },
  "message": "Bulk applications created successfully"
}
```

---

#### `GET /api/v1/applications/:id`
- **Purpose:** Get single application by ID.
- **Access:** Authenticated (Owner only).

---

#### `PATCH /api/v1/applications/:id`
- **Purpose:** Modify an application before allotment processing.
- **Access:** Authenticated (Owner only).
- **Business Rules:** Modification is strictly rejected if application status is not `PENDING` (`400 Bad Request`, `APPLICATION_NOT_PENDING`). Recalculates shares, amounts, and re-validates quota limits if lots or category are altered.

---

#### `DELETE /api/v1/applications/:id`
- **Purpose:** Cancel a submitted application.
- **Access:** Authenticated (Owner only).
- **Business Rules:** Blocked if status is not `PENDING` (`400 Bad Request`).

---

### 12.9 Post-Bidding Lifecycle & Profit Engine

#### `POST /api/v1/applications/:id/allotment`
- **Purpose:** Record allotment status for an application.
- **Access:** Authenticated (Owner only).
- **Validation Rules (`req.body`):**
  - `statusCode`: string, required (`ALLOTTED`, `PARTIALLY_ALLOTTED`, `NOT_ALLOTTED`).
  - `sharesAllotted`: integer, required if `PARTIALLY_ALLOTTED`, optional if `ALLOTTED`.
- **Request Body Example:**
```json
{
  "statusCode": "ALLOTTED",
  "sharesAllotted": 100
}
```
- **Response Body (`200 OK`):** Returns updated application with calculated `allottedAmount`, `refundAmount`, and `refundStatus`.
- **Business Rules:** Blocked if shares have already been sold (`SHARES_ALREADY_SOLD`).

---

#### `POST /api/v1/applications/batch-allotment`
- **Purpose:** Process batch allotment updates across multiple applications in a transaction.
- **Access:** Authenticated.
- **Validation Rules (`req.body`):**
  - `ipoId`: integer, required.
  - `items`: array of objects (min 1):
    - `applicationId`: integer, required.
    - `statusCode`: string, required (`ALLOTTED`, `PARTIALLY_ALLOTTED`, `NOT_ALLOTTED`).
    - `sharesAllotted`: integer, optional.
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "totalUpdated": 2,
    "applications": [ ... ]
  },
  "message": "Batch allotment recorded successfully"
}
```

---

#### `POST /api/v1/applications/:id/refund`
- **Purpose:** Mark pending refund as received.
- **Access:** Authenticated (Owner only).
- **Validation Rules (`req.body`):**
  - `refundAmount`: number, positive, optional (overrides existing refund amount).
- **Response Body (`200 OK`):** Returns updated application with `refundStatus: { code: 'RECEIVED' }`.
- **Business Rules:** Rejected if `refundAmount <= 0` (`NO_REFUND_DUE`).

---

#### `POST /api/v1/applications/:id/sale`
- **Purpose:** Record share sale on or after listing day, computing gross revenue, gross profit, commissions, net profit, and ROI.
- **Access:** Authenticated (Owner only).
- **Validation Rules (`req.body`):**
  - `salePrice`: number, required, positive, max 2 decimals.
  - `saleDate`: string, required, format `YYYY-MM-DD`.
- **Request Body Example:**
```json
{
  "salePrice": 225.50,
  "saleDate": "2026-10-08"
}
```
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "application": { ... },
    "financials": {
      "sharesApplied": 100,
      "sharesAllotted": 100,
      "minPrice": 140.00,
      "maxPrice": 150.00,
      "salePrice": 225.50,
      "saleDate": "2026-10-08",
      "appliedAmount": 15000.00,
      "allottedAmount": 15000.00,
      "refundAmount": 0.00,
      "refundStatus": "NOT_APPLICABLE",
      "grossRevenue": 22550.00,
      "grossProfit": 7550.00,
      "commissionRate": 15.00,
      "commissionAmount": 1132.50,
      "netProfit": 6417.50,
      "roiPercentage": 42.78,
      "settlementStatus": "PENDING"
    }
  },
  "message": "Share sale recorded successfully"
}
```
- **Business Rules:** Blocked if `sharesAllotted <= 0` (`NO_ALLOTTED_SHARES`) or if `saleDate` is in the future (`INVALID_SALE_DATE`).

---

#### `PATCH /api/v1/applications/:id/settlement`
- **Purpose:** Update settlement status between applicant and funding account.
- **Access:** Authenticated (Owner only).
- **Validation Rules (`req.body`):**
  - `settlementStatusCode`: string, required (`NOT_REQUIRED`, `PENDING`, `SETTLED`).
- **Response Body (`200 OK`):** Returns updated application.

---

#### `GET /api/v1/applications/:id/financials`
- **Purpose:** Get calculated financial breakdown for an application.
- **Access:** Authenticated (Owner only).
- **Response Body (`200 OK`):** Returns `ApplicationFinancials` object.

---

### 12.10 Allotment Verification Subsystem

#### `POST /api/v1/allotment/check`
- **Purpose:** Check allotment status for any PAN and IPO.
- **Access:** Authenticated (`Bearer <JWT>`).
- **Validation Rules (`req.body`):**
  - `ipoId`: integer, positive, required.
  - `pan`: string, required, valid Indian PAN (`/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/`).
- **Request Body Example:**
```json
{
  "ipoId": 1,
  "pan": "ABCDE1234F"
}
```
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "ipoId": 1,
    "ipoName": "SS Retail Limited",
    "pan": "ABCDE1234F",
    "registrar": "Kfin Technologies Limited",
    "isAllotmentDeclared": true,
    "status": "ALLOTTED",
    "sharesApplied": 100,
    "sharesAllotted": 100,
    "applicantName": "RAJESH KUMAR",
    "applicationNumber": "10492812",
    "source": "DATABASE_CACHE",
    "checkedAt": "2026-10-05T15:45:00.000Z",
    "message": "Successfully allotted 100 shares (Retrieved from Database)."
  },
  "message": "Allotment status verified successfully"
}
```
- **Resolution Flow:**
  1. Checks `allotment_checks` database table. If record with status `ALLOTTED`, `NOT_ALLOTTED`, or `NOT_FOUND` exists, returns from `DATABASE_CACHE` in ~10ms.
  2. If not in cache, checks if user has resolved application in `ipo_applications` (`DATABASE_APPLICATION`).
  3. If not found in DB, connects to official registrar portal live (`REGISTRAR`):
     - Verifies allotment is announced. If not announced, returns `status: 'NOT_DECLARED'`.
     - Queries registrar by PAN.
     - Saves result into `allotment_checks` (including `NOT_FOUND` records) for subsequent instant retrieval.

---

#### `POST /api/v1/allotment/applications/:id/check` or `POST /api/v1/applications/:id/check-allotment`
- **Purpose:** Check allotment for a specific user application by ID.
- **Access:** Authenticated (Owner only).
- **Route Params:** `id` (Application ID).
- **Business Logic:** Automatically derives PAN from linked Demat account or application identifier and queries allotment service. Automatically updates application allotment status and amounts if allotted.

---

#### `POST /api/v1/allotment/ipos/:id/check-declared`
- **Purpose:** Admin on-demand verification of whether an IPO's allotment has been announced on the registrar portal.
- **Access:** Admin only.

---

### 12.11 Dashboard & Analytics

#### `GET /api/v1/dashboard/summary`
- **Purpose:** Aggregate portfolio summary statistics across all applications for the authenticated user.
- **Access:** Authenticated.
- **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "totalApplications": 12,
    "statusCounts": {
      "pending": 2,
      "allotted": 6,
      "partiallyAllotted": 1,
      "notAllotted": 3
    },
    "totalAppliedAmount": 180000.00,
    "totalActualFundedAmount": 180000.00,
    "totalAllottedAmount": 105000.00,
    "totalRefundAmount": 75000.00,
    "totalRefundReceived": 60000.00,
    "totalRefundPending": 15000.00,
    "totalGrossRevenue": 157500.00,
    "totalGrossProfit": 52500.00,
    "totalCommissionEarned": 7875.00,
    "totalNetProfit": 44625.00,
    "overallRoiPercentage": 42.50
  },
  "message": "Dashboard summary retrieved successfully"
}
```

---

#### `GET /api/v1/dashboard/by-ipo`
- **Purpose:** Grouped portfolio financial performance breakdown by IPO.
- **Access:** Authenticated.
- **Response Body (`200 OK`):** Array of `IpoBreakdownItem` objects.

---

#### `GET /api/v1/dashboard/by-demat`
- **Purpose:** Grouped portfolio financial performance breakdown by Demat account holder.
- **Access:** Authenticated.
- **Response Body (`200 OK`):** Array of `DematBreakdownItem` objects.

---

## 13. Error Code Reference & HTTP Status Standards

| HTTP Status | Error Code | Description / Trigger Scenario |
| :--- | :--- | :--- |
| `400 Bad Request` | `VALIDATION_ERROR` | Joi/Celebrate schema validation failed on body, params, or query. |
| `400 Bad Request` | `RETAIL_LIMIT_EXCEEDED` | Applied amount exceeds ₹2,00,000 for Retail quota. |
| `400 Bad Request` | `SHNI_MIN_LIMIT` | Applied amount is $\le$ ₹2,00,000 for Small HNI quota. |
| `400 Bad Request` | `SHNI_MAX_LIMIT` | Applied amount exceeds ₹10,00,000 for Small HNI quota. |
| `400 Bad Request` | `BHNI_MIN_LIMIT` | Applied amount is $\le$ ₹10,00,000 for Big HNI quota. |
| `400 Bad Request` | `IPO_BIDDING_CLOSED` | Attempted application submission for closed, allotted, or listed IPO. |
| `400 Bad Request` | `APPLICATION_NOT_PENDING` | Attempted modification of an application that is already processed. |
| `400 Bad Request` | `CANNOT_CANCEL_PROCESSED_APPLICATION` | Attempted deletion of an application with status other than `PENDING`. |
| `400 Bad Request` | `SHARES_ALREADY_SOLD` | Attempted allotment change after shares have already been sold. |
| `400 Bad Request` | `NO_ALLOTTED_SHARES` | Attempted recording sale for an application with 0 allotted shares. |
| `400 Bad Request` | `INVALID_SALE_DATE` | Sale date format invalid or date is in the future. |
| `400 Bad Request` | `NO_REFUND_DUE` | Attempted recording refund when refund amount is 0. |
| `400 Bad Request` | `CANNOT_DELETE_ACTIVE_IPO` | Attempted deletion of an IPO with active user bids. |
| `400 Bad Request` | `UNSUPPORTED_REGISTRAR` | Allotment check requested for unsupported registrar. |
| `401 Unauthorized` | `TOKEN_MISSING` | Missing `Authorization: Bearer <token>` header. |
| `401 Unauthorized` | `INVALID_TOKEN` | JWT verification failed or token has expired. |
| `401 Unauthorized` | `INVALID_CREDENTIALS` | Invalid email or password provided during login. |
| `401 Unauthorized` | `ACCOUNT_DEACTIVATED` | User account deactivated by system administrator. |
| `403 Forbidden` | `FORBIDDEN_ROLE` | Authenticated user lacks required role (e.g. non-admin accessing admin route). |
| `404 Not Found` | `NOT_FOUND` | Requested entity (IPO, Demat, Application, Lookup) does not exist. |
| `409 Conflict` | `DUPLICATE_EMAIL` | Account with provided email already exists. |
| `409 Conflict` | `DUPLICATE_MOBILE` | Account with provided mobile number already exists. |
| `409 Conflict` | `DUPLICATE_PAN` | Account or Demat with provided PAN already exists. |
| `409 Conflict` | `DUPLICATE_APPLICATION` | Demat account has already applied for the specified IPO. |
| `409 Conflict` | `DUPLICATE_IN_BATCH` | Duplicate Demat account detected within the same bulk submission. |
| `500 Internal Server` | `INTERNAL_ERROR` | Unhandled exception or registrar portal network failure. |

---

*Document compiled and verified against the live implementation of IPO Manager Backend.*
