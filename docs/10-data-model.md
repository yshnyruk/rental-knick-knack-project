# Data Model (conceptual)
> **Status:** Approved
> **Completeness:** Complete
> **Source:** Owner

## Entities
| ID | Entity | Description | Key information |
|----|--------|-------------|-----------------|
| E-01 | Costume | A unique children's costume for rent | Height and age range (inclusive); pieces; categories; up to six photos (first is the cover); description; damage notes; **Status:** shown / hidden / taken out |
| E-02 | Costume piece | A part that comes with a costume | Name |
| E-03 | Category | A browsing group | Name; set (costumes or knick-knacks) |
| E-04 | Costume booking | One or more costumes for a chosen day | Costumes, each booked or canceled; day; contact details (name, phone, email); price, booking fee and deposit as of booking time; fee paid online or marked paid by the owner; **Status:** booked / picked up / finished / canceled / no-show |
| E-05 | Knick-knack | A homemade item for sale | Price; weight (required); returnable or not; categories; stock quantity; up to six photos; description; **Status:** shown / hidden |
| E-06 | Knick-knack order | A customer's order of knick-knacks | Number; contact details (name, phone, email); items and quantities, each item cancelable; pickup or post; post service; delivery details; delivery charge; tracking number; total; payment method: online / cash on collection / cash on delivery with prepayment; date received; **Status:** placed / collected / sent / received / returned (parcel not collected) / canceled |
| E-07 | Customer account | Someone who has signed in by email code; guests have none | Email (the sign-in address); name and phone to prefill forms |
| E-08 | Shop settings | The owner's single set of values | Costume price; booking fee; deposit; pickup time; return time; pickup address |
| E-09 | Payment | Money paid or returned | Booking or order; type: booking fee / order payment / cash-on-delivery prepayment; amount; method; result; retries; flagged; **Status:** paid / refunded online / kept / returned personally by the owner |
| E-10 | Return request | A request to return knick-knacks | Order; items and quantities; rejection reason; **Status:** requested / approved / rejected / items received / refunded |
| E-11 | Change history | A record of every change to bookings, orders and return requests | What changed; who; when; reason |

## Relationships
| Entity | Relationship | Entity |
|--------|--------------|--------|
| Customer account | shows (by contact email) | Costume booking |
| Costume booking | is for | Costume (one or more) |
| Costume | has | Costume piece (one or more) |
| Costume / Knick-knack | belongs to | Category (own set) |
| Customer account | shows (by contact email) | Knick-knack order |
| Knick-knack order | includes | Knick-knack (one or more, with quantity) |
| Shop settings | give amounts to | Costume booking |
| Costume booking / Knick-knack order | is paid or refunded through | Payment |
| Knick-knack order | can have | Return request |
| Return request | lists | Knick-knacks from the order |
| Costume booking / Knick-knack order / Return request | is recorded in | Change history |
