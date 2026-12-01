# LeaveFlow — Business Requirements Document

| Field | Value |
|---|---|
| Document ID | BRD-DEMO-004 |
| Version | 1.0 |
| Date | 2026-12-01 |
| Status | Draft for planning |
| Owner | Product Owner, Human Resources |

## 1. Background

Employees currently request leave by email. HR tracks requests in a shared spreadsheet, requests are sometimes missed,
and employees cannot see whether their request has been decided. HR wants a simple web application to replace the email
and spreadsheet process.

## 2. Business objectives

- Give employees one place to request leave and see its status.
- Give HR one queue of requests awaiting a decision.
- Keep a record of every decision.

## 3. Scope

In scope: a web application used in desktop browsers, for one company, covering annual, sick and unpaid leave.

Out of scope: sign-in (the application sits behind the company network gateway, which already identifies every user by
email), leave balances and accruals, public holidays, payroll integration, email notifications, line-manager approval.

## 4. Users

| Role | Interest |
|---|---|
| Employee | Wants to request leave and know whether it was approved. |
| HR officer | Wants to see pending requests and approve or reject them. |

## 5. Business requirements

1. An employee can submit a leave request with a leave type (annual, sick or unpaid), a start date, an end date and an
   optional reason of up to 200 characters.
2. A request is refused if its end date is before its start date, or if it overlaps another of the employee's pending
   or approved requests.
3. An employee can see all of their own requests, newest first, with their status: pending, approved, rejected or
   cancelled.
4. An employee can cancel their own request while it is still pending.
5. An HR officer can see all pending requests from all employees, oldest first.
6. An HR officer can approve or reject a pending request. A rejection must include a comment, which the employee can
   see.
7. Each decision records who made it and when.

## 6. Non-functional requirements

- Pages load in under 2 seconds with up to 5,000 requests.
- Only HR officers can see other employees' requests or make decisions.
- Decided requests cannot be edited or deleted.

## 7. Success measures

- All leave requests are made through the application within one month of launch.
- Leave is no longer tracked in the HR spreadsheet.

## 8. Assumptions

- The network gateway provides each user's email and display name.
- The list of HR officers' email addresses is known in advance and changes rarely.
