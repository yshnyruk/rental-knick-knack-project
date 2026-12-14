# Business Rules
> **Status:** Approved
> **Completeness:** Partial

Applies to: BP → [05-business-processes.md](05-business-processes.md), E → [10-data-model.md](10-data-model.md).

| ID | Rule | Applies to | Source |
|----|------|------------|--------|
| BR-01 | The same costume can't be booked by two customers for the same date. | BP-01 | Owner |
| BR-02 | Each costume is a single, unique item with a height range and an age range. | E-01 | Owner |
| BR-03 | Costumes are picked up in person only, at the owner's home. | BP-02 | Owner |
| BR-04 | Knick-knacks are picked up at the owner's home or sent by post. | BP-04 | Owner |
| BR-05 | A costume booking is for a chosen day and can include one or more costumes. | BP-01 | Owner |
| BR-06 | If a costume doesn't fit at pickup, the owner offers a swap for a costume free that day. | BP-02 | Owner |
| BR-07 | A swap needs the customer's agreement. | BP-02, BP-03 | Owner |
| BR-08 | A damaged costume is fixed if possible; if not, it's taken out of rental and each booking is canceled or swapped. | BP-03 | Owner |
| BR-09 | Costumes and knick-knacks have separate category sets; an item can belong to several categories within its set. | E-03 | Owner |
| BR-10 | A knick-knack's count goes down when ordered and back up when canceled. | BP-04 | Owner |
| BR-11 | The piece list only shows customers what comes with a costume. | E-02 | Owner |
| BR-12 | The website messages customers automatically; the owner handles anything it can't. | BP-05 | Owner |
| BR-13 | A knick-knack order gets a single confirmation; post orders get no shipping notice. | BP-04 | PM suggestion, accepted by owner |
| BR-14 | If one costume in a booking can't be given, the customer still gets the others. | BP-02 | Owner |
| BR-15 | Costume bookings and knick-knack orders are always separate. | BP-01, BP-04 | PM suggestion, accepted by owner |
| BR-16 | Another customer can book a costume for the day it comes back. | BP-02 | Owner |
| BR-17 | A booking not picked up by the end of the booked day becomes a no-show automatically: the costume becomes available to others and the booking fee isn't returned. | BP-02 | Owner; PM suggestion, accepted by owner |
| BR-18 | All costumes share one price, deposit and booking fee, set by the owner; changes apply only to new bookings. | E-08 | Owner |
| BR-19 | The booking fee is per costume, paid online at booking; the rest of the price and the deposit are paid at pickup; the deposit stays outside the system. | BP-01, BP-02 | Owner |
| BR-20 | Canceling a costume before the booked day starts (00:00) refunds its booking fee; later cancellations don't. | BP-06 | Owner |
| BR-21 | If a costume doesn't fit and the customer refuses a swap, its booking fee isn't returned. | BP-02 | Owner |
| BR-22 | If the owner can't provide a booked costume (damaged, in repair, or not brought back by the previous customer) and the customer refuses a swap, that costume's booking fee is returned. | BP-02, BP-03 | Owner |
| BR-23 | Knick-knacks are paid online by card, Apple Pay or Google Pay, or in cash on collection at the owner's home or the post office; cash at the post office needs a prepayment (BR-53). | BP-04 | Owner |
| BR-24 | Pickup orders must be collected within 3 days of being placed; otherwise they're canceled, items go back on sale and online-paid orders are refunded. | BP-04 | Owner; PM suggestion, accepted by owner |
| BR-25 | A post order's total is the items plus a delivery charge calculated from the post service's rates; no tax or discounts for now. | BP-04 | Owner |
| BR-26 | Parcels go only within Ukraine, with the details the chosen post service needs. | BP-04 | Owner |
| BR-27 | Returnable items can be returned within 14 days of receipt (collection at the owner's home, or at the post office per tracking). The owner approves or rejects; money goes back once items arrive. A request covers some or all items; one open request per order; a new one is allowed after a rejection. | BP-07 | Owner |
| BR-28 | During online payment, items are held for 20 minutes; unpaid bookings or orders are then canceled. | BP-08 | Owner |
| BR-29 | A payment arriving after cancellation is fully refunded and the owner is notified. | BP-08 | Owner |
| BR-30 | A failed refund is retried up to three more times, an hour apart, then flagged for the owner. | BP-08 | PM suggestion, accepted by owner |
| BR-31 | Customers give their name, phone number and email address. The owner may enter a booking without an email; that customer gets no messages. These details are kept on each booking and order as given. | E-07 | Owner; changed with the owner, 2026-12-03 (email became required when messages went email-only) and 2026-12-08 (kept per booking and order) |
| BR-32 | Until pickup, customers can cancel whole bookings or single costumes, and swap a costume for one free the same day; after pickup, neither is possible. | BP-02, BP-06 | Owner; PM suggestion, accepted by owner |
| BR-33 | Customers can cancel whole knick-knack orders or single items: pickup orders until collected, post orders until sent. | BP-06 | Owner; PM suggestion, accepted by owner |
| BR-34 | Partial cancellations follow the same rules per costume or item; canceled online-paid knick-knacks are refunded in full. | BP-06 | PM suggestion, accepted by owner |
| BR-35 | If a costume isn't brought back, the owner recovers it outside the website. | BP-02 | Owner |
| BR-36 | Pickup orders have no "ready" step and can be collected straight away. | BP-04 | Owner |
| BR-37 | Returns come back by post, with the customer paying the postage, or are dropped off at the owner's home. | BP-07 | PM suggestion, accepted by owner; Owner |
| BR-38 | Pickup is after 3 p.m. on the booked day and return is until 11 a.m. the next day; shown on the website and in the confirmation, changeable by the owner, for information only. | BP-01, BP-02 | Owner; PM suggestion, accepted by owner |
| BR-39 | Hiding a costume only affects what customers see: it can't be booked on the website until shown again, and its existing bookings stay as they are. | BP-03 | Owner |
| BR-40 | Costumes can be booked from the same day up to two months ahead. | BP-01 | Owner |
| BR-44 | A whole post order canceled before sending gets its delivery charge back (for cash on delivery, the prepayment); for single items, the charge is recalculated and the difference returned. | BP-06 | Owner; PM suggestion, accepted by owner |
| BR-46 | On returns, the customer gets back the item price only, not the delivery charge; for cash-paid orders (including cash on delivery), the owner returns the money in cash or by card transfer and marks it as returned. | BP-07 | Owner; PM suggestion, accepted by owner |
| BR-47 | A parcel never collected is marked returned when it comes back; items go back on sale; online-paid items are refunded, not the delivery charge; for cash on delivery, the owner keeps the prepayment. | BP-04 | PM suggestion, accepted by owner; Owner |
| BR-48 | Age and height ranges include both ends. | E-01 | PM suggestion, accepted by owner |
| BR-49 | Each item has at most six photos. | E-01, E-05 | PM suggestion, accepted by owner |
| BR-50 | Every knick-knack must have a weight; it can't be saved without one. | E-05 | Owner |
| BR-51 | A changed returnable mark affects only new orders. | E-05 | PM suggestion, accepted by owner |
| BR-52 | For a booking the owner enters, the fee is either marked as paid or paid through a link with a 20-minute hold; [MT-01](08-functional-requirements.md) is sent either way. | BP-01 | Owner; PM suggestion, accepted by owner |
| BR-53 | Cash on delivery by post needs an online prepayment covering delivery both ways. It counts toward the order total, and the rest is paid in cash at the post office. Partial cancellations and a prepayment larger than the total: TBD. | BP-04, BP-06 | Owner; PM suggestion, accepted by owner |
| BR-54 | A customer mid-payment keeps the amounts shown when payment started. | BP-08 | PM suggestion, accepted by owner |
| BR-55 | A name typed on the website is at most 60 characters of letters, spaces, apostrophes, hyphens and initials. A name the owner enters only has the length limit. | E-04, E-06 | Owner, 2026-12-08 |
| BR-56 | One email or phone number has at most two cash-on-pickup orders waiting to be collected. | E-06 | Owner, 2026-12-08 |
| BR-57 | A return photo never sent with a request is deleted after a day; a rejected or refunded request's photos are deleted after 30 days. | E-10 | Owner, 2026-12-08 |
