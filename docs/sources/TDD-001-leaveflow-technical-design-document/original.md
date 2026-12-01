# LeaveFlow — Technical Design Document

| Field | Value |
|---|---|
| Document ID | TDD-DEMO-004 |
| Version | 1.0 |
| Date | 2026-12-01 |
| Status | Draft for planning |
| Implements | BRD-DEMO-004 LeaveFlow v1.0 |
| Owner | Tech Lead, Human Resources |

## 1. Purpose

This document describes how the LeaveFlow application is built. It does not change the business scope in
BRD-DEMO-004.

## 2. Architecture

```
Browser (plain HTML + JS) ──HTTP──> API service (Node.js, TypeScript) ──> SQLite file
          ▲
   network gateway adds X-User-Email, X-User-Name
```

| Component | Technology | Responsibility |
|---|---|---|
| Web pages | Two static HTML pages with vanilla JavaScript | The employee page and the HR page. |
| API service | Node.js 22, Hono | REST API, validation, role check. Serves the static pages. |
| Database | SQLite (one file, `better-sqlite3`) | Stores leave requests. |

One process, one container. No background jobs and no build step for the pages.

## 3. Identity

- The gateway sets `X-User-Email` and `X-User-Name` on every request. The API returns `401 no_user` when the email is
  missing.
- A user is an HR officer when their email is in the comma-separated `HR_EMAILS` environment variable.

## 4. Data model

```
leave_request(
  id, employee_email, employee_name,
  type            -- 'annual' | 'sick' | 'unpaid'
  start_date, end_date,          -- ISO dates, inclusive
  reason,                        -- nullable, up to 200 characters
  status          -- 'pending' | 'approved' | 'rejected' | 'cancelled'
  created_at,
  decided_by, decided_at, decision_comment   -- set on approve or reject
)
  check (end_date >= start_date)
  index (employee_email, created_at desc)
  index (status, created_at)
```

The table is created at start-up if it does not exist. No migration tool. Status changes are a single conditional
`UPDATE ... WHERE status = 'pending'`, so a decided request cannot change again.

## 5. API

All endpoints are under `/api`, JSON in and out. Errors use `{ "code": string, "message": string }`.

| Method and path | Who | Description |
|---|---|---|
| `GET /me` | any | The user's email, name and whether they are an HR officer. |
| `GET /requests/mine` | any | The user's own requests, newest first. |
| `POST /requests` `{ type, startDate, endDate, reason? }` | any | Creates a pending request. `422 invalid_request` for a bad type, dates or reason length; `409 overlap` if it overlaps the user's pending or approved requests. |
| `POST /requests/{id}/cancel` | owner | Cancels a pending request. `409 not_pending` otherwise; `404` if it is not the user's. |
| `GET /requests/pending` | HR | All pending requests, oldest first. `403 forbidden` for others. |
| `POST /requests/{id}/approve` | HR | Approves a pending request. `409 not_pending` otherwise. |
| `POST /requests/{id}/reject` `{ comment }` | HR | Rejects a pending request. `422 comment_required` if the comment is empty. |

## 6. Web pages

| Page | Route | Notes |
|---|---|---|
| My leave | `/` | A form (type, start date, end date, reason) above a table of the user's requests with status, decision comment and a Cancel button on pending rows. HR officers also see a link to the HR page. |
| Pending requests | `/hr` | A table of pending requests with employee, type, dates and reason, and Approve and Reject buttons. Reject asks for a comment. Non-HR users are redirected to `/`. |

## 7. Testing

- API tests with an in-memory SQLite database: create, invalid dates, overlap, cancel, cancel refused once decided,
  approve, reject without comment refused, HR endpoints refused for employees, missing header.
- No end-to-end tests.

## 8. Deployment

- Configuration by environment variables: `DATABASE_FILE`, `HR_EMAILS`, `PORT`.
- Environments: development (`npm run dev`, setting the identity headers by hand) and production.
