# Data Model (conceptual)
> **Status:** Draft
> **Completeness:** Complete

## Entities
| ID | Entity | Description | Key information | Where it lives today | Source |
|----|--------|-------------|-----------------|----------------------|--------|
| E-01 | Costume | A unique children's costume for rent | Height and age range (both ends included); pieces; categories; up to six photos (first is the cover); description; available, hidden or taken out; damage notes | Not discussed | Owner; Owner (confirmed from EX-01); PM suggestion, accepted by owner |
| E-02 | Costume piece | A part that comes with a costume | Name | Not discussed | Owner (confirmed from EX-01, corrected) |
| E-03 | Category | A browsing group; separate sets for costumes and knick-knacks | Name; set. Costume examples: boys, girls, animals, princess | Not discussed | Owner; Owner (confirmed from EX-01) |
| E-04 | Costume booking | One or more costumes for a chosen day | Costumes; day; customer; amounts at booking time; fee paid online or marked paid by the owner; booked, picked up, finished, cancelled or no-show | The owner's notebook | Owner; Owner (confirmed from EX-01); PM suggestion, accepted by owner |
| E-05 | Knick-knack | A homemade item for sale | Price; weight (required); returnable or not; categories; count; up to six photos; description; shown or hidden | Not discussed | Owner; Owner (confirmed from EX-01) |
| E-06 | Knick-knack order | A customer's order of knick-knacks | Items and quantities; pickup or post; post service; delivery details; delivery charge; total; card online, cash on collection, or cash on delivery with a prepayment; placed, collected, sent, received, returned (parcel not collected) or cancelled; date received | Calls and messenger messages | Owner; Owner (confirmed); PM suggestion, accepted by owner |
| E-07 | Customer | A person who books or orders | Name; phone (required); email (optional); account or guest | Not discussed | Owner; Owner (confirmed from EX-01) |
| E-08 | Shop settings | The owner's single set of values | Costume price, booking fee, deposit; pickup time; return time | Not discussed | Owner; Owner (confirmed from EX-01) |
| E-09 | Payment | Money paid or returned | Booking or order; booking fee, order payment or cash-on-delivery prepayment; paid, refunded online, kept, or returned personally by the owner; amount; method; result; retries; flagged | Not discussed | Owner (confirmed from EX-01); Owner; PM suggestion, accepted by owner |
| E-10 | Return request | A request to return knick-knacks | Order; items and quantities; requested, approved, rejected, items received, refunded | Not discussed | Owner (confirmed from EX-01) |
| E-11 | Change history | A record of every change | What changed, who, when, and the reason | Not discussed | Owner (confirmed from EX-01) |

## Relationships
| Entity | Relationship | Entity |
|--------|--------------|--------|
| Customer (optional for guests) | makes | Costume booking |
| Costume booking | is for | Costume (one or more) |
| Costume | has | Costume piece |
| Costume / Knick-knack | belongs to | Category (own set) |
| Customer (optional for guests) | places | Knick-knack order |
| Knick-knack order | includes | Knick-knack |
| Shop settings | give amounts to | Costume booking |
| Costume booking / Knick-knack order | is paid or refunded through | Payment |
| Knick-knack order | can have | Return request |
| Return request | lists | Knick-knacks from the order |
| Costume booking / Knick-knack order / Return request | is recorded in | Change history |

Sources: Owner (confirmed from EX-01); Owner
