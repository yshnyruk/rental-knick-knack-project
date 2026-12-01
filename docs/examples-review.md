# Examples Review
> **Status:** Draft
> **Completeness:** Complete

*These are the owner's earlier materials. They were treated as propositions, not as a source of truth. Only the elements the owner confirmed appear in the other documents.*

### EX-01: "ERD v7: Costume Rental and Homemade Products Shop" (ERD_Example.md)
- **Type:** Diagram (data diagram with written rules and its own open points)
- **Made by / purpose:** Shared by the owner (author not discussed). It describes the information the shop needs to keep.
- **Intent:** Describe what information the shop needs to keep so the owner can rent out children's costumes for a chosen day and sell knick-knacks for pickup or delivery by post. [Source: Owner (confirmed)]

| ID | Type | Element | Description | State | Result |
|----|------|---------|-------------|-------|--------|
| EX-01-F01 | Candidate element | "Homemade products" | Owner says "knick-knacks" | Corrected | D-01 |
| EX-01-F02 | Candidate element | Costumes on site; products pickup or post | Confirmed | Kept | BR-03, BR-04 |
| EX-01-F03 | Candidate element | Optional account; guests | Confirmed | Kept | FR-11 |
| EX-01-F04 | Candidate element | Unique costume with height and age range | Confirmed | Kept | BR-02 |
| EX-01-F05 | Candidate element | Pieces as a checklist | Shown to customers only | Corrected | D-02 |
| EX-01-F06 | Candidate element | Categories in separate sets | Confirmed | Kept | BR-09 |
| EX-01-F07 | Candidate element | Costume made unavailable | Confirmed | Kept | FR-14 |
| EX-01-F08 | Candidate element | Cancel or swap affected bookings | Confirmed | Kept | FR-15 |
| EX-01-F09 | Candidate element | Product stock count | Confirmed | Kept | BR-10 |
| EX-01-F10 | Candidate element | One owner, single sign-in | Confirmed | Kept | FR-22 |
| EX-01-F11 | Candidate element | One booking per costume per date | Return day stays bookable | Kept | BR-01, BR-16 |
| EX-01-F12 | Conflict | Messages by email | Viber or SMS, plus email copy | Corrected | D-06, D-17 |
| EX-01-F13 | Conflict | Post service filled in when sent | Chosen by the customer | Corrected | D-05 |
| EX-01-F14 | Gap | (missing) Swap at pickup | Owner offers, or customer checks the website | Corrected | D-33 |
| EX-01-F15 | Gap | (missing) Owner notification | Viber with email copy | Corrected | D-08, D-38 |
| EX-01-F16 | Candidate element | Several costumes per booking | Confirmed | Kept | D-10 |
| EX-01-F17 | Inconsistency | Removing costumes from a booking | Others stay | Corrected | D-12 |
| EX-01-F18 | Candidate element | Return the day after | Confirmed | Kept | BR-38 |
| EX-01-F19 | Candidate element | Overdue costume shown | Owner: not needed, keep it simple | Discarded | D-49 |
| EX-01-F20 | Candidate element | Owner marks picked up and completed | Confirmed | Kept | D-32 |
| EX-01-F21 | Candidate element | No-show: booking ends, fee kept | Confirmed; automatic at the end of the day | Kept | BR-17, BR-41 |
| EX-01-F22 | Candidate element | Customer cancellation; guest reference and email | Self-cancel; guest link | Corrected | D-14, D-15 |
| EX-01-F23 | Conflict | Order steps with "ready"; cancel until ready or shipped | No "ready"; cancel until collected or sent | Corrected | D-27, D-34 |
| EX-01-F24 | Gap | Uncollected pickup orders | 3 days from ordering | Corrected | D-21, D-47 |
| EX-01-F25 | Candidate element | Delivery address details | Whatever the post service needs | Kept | BR-26 |
| EX-01-F26 | Candidate element | Contact details | Name and phone required, email optional | Corrected | D-18 |
| EX-01-F27 | Candidate element | Photos (first is cover), descriptions | Up to six photos | Kept | D-37, D-46 |
| EX-01-F28 | Candidate element | Name, hryvnias and Kyiv time, change history, hide product, damage notes, stock-miscount cancellation | Confirmed | Kept | D-39 |
| EX-01-F29 | Inconsistency | Cancellation reasons kept differently | Reasons kept in the change history | Corrected | D-39 |
| EX-01-F30 | Candidate element | One price, fee, deposit; new bookings only | Confirmed | Kept | BR-18 |
| EX-01-F31 | Candidate element | Only the fee online; rest at pickup | Confirmed | Kept | BR-19 |
| EX-01-F32 | Candidate element | Fee per costume | Confirmed | Kept | FR-28 |
| EX-01-F33 | Candidate element | Cancel cut-off at the end of the day before | Confirmed | Kept | BR-20 |
| EX-01-F34 | Candidate element | Fee returned when a costume is unavailable | Confirmed; also for late returns | Kept | BR-22 |
| EX-01-F35 | Candidate element | Hold of 15–20 minutes | 20 minutes | Corrected | D-24 |
| EX-01-F36 | Candidate element | Late payment refunded | Confirmed | Kept | BR-29 |
| EX-01-F37 | Candidate element | Failed refund flagged | Retried first | Corrected | D-22 |
| EX-01-F38 | Candidate element | Named providers; methods | Any usual service; all methods | Corrected | D-25 |
| EX-01-F39 | Candidate element | Cash for pickup only | Also at the post office, with a prepayment covering delivery both ways | Corrected | D-26, D-52 |
| EX-01-F40 | Candidate element | No delivery charge | Automatic delivery charge; weight required | Corrected | D-23, D-51 |
| EX-01-F41 | Candidate element | Product returns | Confirmed; return method and delivery charge rule added | Kept | BR-27, BR-46, D-35 |
| EX-01-F42 | Candidate element | Pickup and return times for information | Confirmed; also in the confirmation | Kept | D-36 |
| EX-01-F43 | Candidate element | No "on hold" state for costumes | Temporary hide added | Corrected | D-40 |
| EX-01-F44 | Unclear | EX-01's own note: check Ukrainian consumer law for returnable items | Not settled | Open | OQ-34 |

| Original | Corrected | Decision |
|----------|-----------|----------|
| "Homemade products" | "Knick-knacks" | D-01 |
| Pieces as a checklist | Shown to customers only | D-02 |
| Post service filled in when sent | Chosen by the customer | D-05 |
| Email messages | Viber or SMS, with email copy | D-06, D-17 |
| (no owner notification) | Viber notification with email copy | D-08, D-38 |
| Last costume removed cancels the booking | Others stay | D-12 |
| Guests use reference and email | Guest link | D-15 |
| Uncollected pickup orders kept indefinitely | Cancelled 3 days after ordering | D-21, D-47 |
| Failed refund flagged | Retried, then flagged | D-22 |
| No delivery charge | Automatic delivery charge, weight required | D-23, D-51 |
| 15–20 minute hold | 20 minutes | D-24 |
| Named providers | Any usual Ukrainian service | D-25 |
| Cash for pickup only | Also at the post office, with a prepayment covering delivery both ways | D-26, D-52 |
| (missing) swap at pickup | Owner offers or customer checks | D-33 |
| "Ready" step; cancel until ready | No "ready"; cancel until collected | D-34 |
| Cancellation reasons kept differently | All in the change history | D-39 |
| Ready or retired only | Plus temporary hide | D-40 |

**Contribution:** Gave most of the shop's structure and almost all of its money rules.

### EX-02: Phone screen designs (Design_Example.zip and six screen images)
- **Type:** Design (mock-ups)
- **Made by / purpose:** Shared by the owner (author not discussed). Six screens: main catalogue, costume rental list, costume details window, search results, basket, order form.
- **Intent:** A rough idea of what the shop could look like; not the final design. [Source: Owner (confirmed)]

| ID | Type | Element | Description | State | Result |
|----|------|---------|-------------|-------|--------|
| EX-02-F01 | Candidate element | Colour scheme | Owner likes it | Kept | NFR-04 |
| EX-02-F02 | Candidate element | Text style | Owner likes it | Kept | NFR-05 |
| EX-02-F03 | Candidate element | Two items per row | Bento grid instead | Corrected | D-04 |
| EX-02-F04 | Gap | (missing) Liquid glass look | Owner's addition | Corrected | D-09 |
| EX-02-F05 | Candidate element | Phone-sized screens | Website opened on a phone | Kept | D-03 |
| EX-02-F06 | Unclear | Name "YULETIDE." | Owner will choose a name later | Open | OQ-01 |
| EX-02-F07 | Conflict | One basket for costumes and knick-knacks | Separate orders | Discarded | D-13 |
| EX-02-F08 | Candidate element | Recent searches, chips, favourites, badges, form fields, bottom menu | Owner: can be changed | Discarded | — |
| EX-02-F09 | Inconsistency | Age, height and date differ across screens | Screens not final | Discarded | — |
| EX-02-F10 | Conflict | Separate fitting appointment | Try-on happens at pickup | Discarded | BP-02 |
| EX-02-F11 | Gap | Photo placeholder | Screens not final | Discarded | — |
| EX-02-F12 | Candidate element | Different prices per costume | One price for all | Discarded | D-20 |
| EX-02-F13 | Candidate element | Payment on receipt or after fitting; reply within 15 minutes | Payment rules come from the owner | Discarded | BR-19, BR-23 |

| Original | Corrected | Decision |
|----------|-----------|----------|
| Two items per row | Bento grid | D-04 |
| (no liquid glass) | Liquid glass style | D-09 |

**Contribution:** Set the visual direction and led to the bento grid and liquid glass choices.
