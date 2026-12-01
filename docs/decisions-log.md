# Decisions Log
> **Status:** Draft
> **Completeness:** Complete

| ID | Decision | Made by | Rationale (if given) | Alternatives considered |
|----|----------|---------|----------------------|-------------------------|
| D-01 | Homemade items are called "knick-knacks" | Owner | Owner's term | "Homemade products" (EX-01) |
| D-02 | The piece list only shows what comes with a costume | Owner | "That's all." | Checklist (EX-01) |
| D-03 | The shop is a website opened on phones | Owner | — | Installed app |
| D-04 | Item lists use a bento grid | Owner | Replaces two per row | Two per row (EX-02) |
| D-05 | Customers choose the post service when ordering | Owner | — | Filled in when sent (EX-01) |
| D-06 | Customer messages by Viber, or SMS without Viber | PM suggestion, accepted by owner | — | Email (EX-01) |
| D-07 | No messages for knick-knack orders. **Replaced by D-11.** | Owner | — | — |
| D-08 | Owner notification for new bookings and orders. Channel in D-38. | Owner | — | — |
| D-09 | EX-02 is a rough idea: keep colours and text style, add liquid glass | Owner | Not final | Use as is |
| D-10 | A booking can include several costumes | Owner | — | One per booking |
| D-11 | One confirmation after a knick-knack order | PM suggestion, accepted by owner | Reverses D-07 | No messages |
| D-12 | Other costumes stay when one can't be given | Owner | "It's not a problem." | Cancel all |
| D-13 | Bookings and knick-knack orders are separate | PM suggestion, accepted by owner | Different pickup rules | One basket (EX-02) |
| D-14 | Customers cancel themselves, single items included, and can swap | Owner; PM suggestion, accepted by owner | — | Owner handles changes |
| D-15 | Guest link in the message and by email; account holders use their account | Owner; PM suggestion, accepted by owner | — | Reference and email (EX-01) |
| D-16 | Costumes bookable for the day they come back | Owner | — | Block the return day |
| D-17 | Every message also as an email copy | Owner | Easy to find later | Viber or SMS only |
| D-18 | Phone required, email optional | Owner | Changed from both required | Both required |
| D-19 | Business money and timing rules are documented; only the cost and schedule of building the shop are left out | Owner (raised); PM corrected an earlier misreading | These are business requirements | Leaving out all money and time topics |
| D-20 | One price, deposit and fee for all costumes; changes for new bookings only | Owner | — | Per-costume prices (EX-02) |
| D-21 | Pickup orders: 3 days to collect | Owner; PM suggestion, accepted by owner | — | Indefinite (EX-01) |
| D-22 | Failed refunds retried three times hourly, then flagged | PM suggestion, accepted by owner | Avoids an endless loop | Flag only; endless retries |
| D-23 | Automatic delivery charge; weight per item; no tax or discounts for now | Owner | "Delivery cost matters" | No charge (EX-01) |
| D-24 | Payment hold of 20 minutes | Owner | — | 15–20 minutes (EX-01) |
| D-25 | Any usual Ukrainian card payment service; card, Apple Pay, Google Pay | Owner | — | Named providers (EX-01) |
| D-26 | Cash on collection also at the post office (prepayment added in D-52) | Owner | — | Pickup only (EX-01) |
| D-27 | Post orders or single items cancellable until sent | Owner (confirmed) | Common in shops | Whole orders only |
| D-28 | The Facebook group stays outside the first version | PM suggestion, accepted by owner | Not needed to start | Integrate it |
| D-29 | The owner enters phone bookings on the website | Owner | — | Keep the notebook |
| D-30 | Partial cancellations follow the same rules per costume or item; card-paid knick-knacks refunded in full | PM suggestion, accepted by owner | — | — |
| D-31 | Late returns: the owner deals with them; the next customer gets a swap or their booking fee back | Owner | — | — |
| D-32 | The owner marks bookings picked up and finished ("late" part replaced by D-49) | Owner (confirmed from EX-01) | — | — |
| D-33 | Swap at pickup: the owner offers free costumes, or the customer checks the website | Owner | — | — |
| D-34 | No "ready" step; pickup orders go placed → collected, post orders placed → sent → received (tracking); the return window starts at receipt | Owner (confirmed); Owner | "Keep it simple" | "Ready" step (EX-01) |
| D-35 | Returns by post (customer pays postage) or drop-off at home | PM suggestion, accepted by owner; Owner | — | Post only; drop-off only |
| D-36 | Pickup after 3 p.m., return until 11 a.m.; shown on the website and in the confirmation; owner can change them | Owner; PM suggestion, accepted by owner | Nobody turns up at the wrong time | Website only |
| D-37 | Photos (first is the cover) plus a description, managed by the owner | Owner; Owner (confirmed from EX-01) | Front, back, details, pieces | — |
| D-38 | Owner notifications on Viber, with an email copy | PM suggestion, accepted by owner | Same channel as customer messages | Telegram |
| D-39 | Keep: customer name, hryvnias and Kyiv time, change history with reasons, hiding knick-knacks, damage notes, stock-miscount cancellation | Owner (confirmed from EX-01) | Hiding is useful for seasonal items | Drop hiding and damage notes |
| D-40 | Costumes can be hidden temporarily, for example during a repair | Owner | — | Only permanent take-out (EX-01) |
| D-41 | Hiding a costume only affects what customers see; its existing bookings stay | Owner | "Hide only visual" | Cancel or swap existing bookings |
| D-42 | The owner enters booking requests that come by messenger, like phone bookings | Owner | — | — |
| D-43 | Message texts MT-01 to MT-04, in Ukrainian | PM suggestion, accepted by owner | Owner asked for a proposal | — |
| D-44 | Test scenarios added as 14-test-scenarios.md | Owner | To check the documentation | — |
| D-45 | Bookings from the same day up to two months ahead | Owner | Three months felt too long | Three months |
| D-46 | Small details: no-date list, inclusive ranges, at most six photos, changes apply going forward, no changes after pickup ("pickup only without weight" part replaced by D-51) | PM suggestion, accepted by owner | — | — |
| D-47 | No-show at the end of the day; delivery charge returned or recalculated on cancellations; 3 days counted from ordering; owner-entered booking fees; uncollected parcels; MT-05 and MT-06 (each confirmed one by one) | PM suggestion, accepted by owner | — | — |
| D-48 | Date picked in the filter or on a costume-page calendar of free days, like Booking | Owner; PM suggestion, accepted by owner | Familiar from rental sites | Filter only |
| D-49 | Costumes are not shown as late; the owner handles late returns personally. Replaces the "late" part of D-32 | Owner | "Keep it simple" | Show late costumes (EX-01; earlier suggestion) |
| D-50 | On returns, the delivery charge isn't refunded; cash-paid returns are handed back by the owner in cash or by card transfer | Owner; PM suggestion, accepted by owner | Customers pay for delivery themselves | Refund delivery too |
| D-51 | Every knick-knack must have a weight; it can't be saved without one. Replaces "pickup only without weight" in D-46 | Owner | — | Allow items without weight for pickup only |
| D-52 | Cash on delivery by post needs an online prepayment covering delivery both ways; it counts towards the total; kept by the owner if the parcel isn't collected; returned if the whole order is cancelled before sending | Owner; PM suggestion, accepted by owner | The owner would otherwise pay for delivery both ways when a parcel isn't collected | No prepayment; prepayment of one-way delivery; card only for post |
