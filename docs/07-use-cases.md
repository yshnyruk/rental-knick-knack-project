# Use Cases
> **Status:** Draft
> **Completeness:** Complete

A → [03-actors-and-users.md](03-actors-and-users.md), BR → [06-business-rules.md](06-business-rules.md), FR and MT → [08-functional-requirements.md](08-functional-requirements.md).

## UC-01: Find a costume free on a chosen day
- **Primary actor:** Customer (A-02)
- **Main flow:**
  1. Opens the costume list; without a date, every costume that isn't hidden or taken out is shown.
  2. Picks a date in the filter or in a costume page's calendar (shows only that costume's free days; a filter date carries over).
  3. Filters by category, age or child's height, or searches.
  4. Opens a costume: photos, description, pieces, full price, deposit, pickup and return times.
- **Related:** FR-01–FR-05, FR-12, FR-13, FR-29, FR-44, FR-45
- **Source:** Owner; PM suggestion, accepted by owner

## UC-02: Book costumes
- **Primary actor:** Customer (A-02)
- **Preconditions:** The costumes are free on the chosen day, between today and two months ahead.
- **Main flow:**
  1. Chooses costumes and a day, signed in or as a guest, giving a name and phone (email optional).
  2. Pays the booking fee for each costume online; costumes are held for 20 minutes.
  3. The costumes can't be booked by others that day.
  4. Gets MT-01 by Viber or SMS, with an email copy and a link.
  5. The owner gets MT-04.
- **Alternative flows:** Unpaid after 20 minutes: canceled, costumes freed.
- **Related:** FR-07, FR-08, FR-11, FR-18, FR-19, FR-21, FR-26–FR-28, FR-33, FR-51
- **Source:** Owner; PM suggestion, accepted by owner

## UC-03: Find and order knick-knacks
- **Primary actor:** Customer (A-02)
- **Main flow:**
  1. Browses, filters or searches.
  2. Orders, giving a name and phone (email optional).
  3. Chooses pickup, or post with a post service and delivery details; for post, the delivery charge is added.
  4. Pays online, or chooses cash on collection; for cash on delivery by post, pays an online prepayment covering delivery both ways and the rest in cash at the post office.
  5. Stock counts go down.
  6. Gets MT-03, with an email copy and a link.
  7. The owner gets MT-04.
- **Alternative flows:**
  - Unpaid online (or prepayment unpaid) after 20 minutes: canceled.
  - Pickup not collected within 3 days of ordering: canceled, items back on sale, refund if paid online.
- **Related:** FR-04–FR-06, FR-09–FR-11, FR-13, FR-16, FR-18, FR-21, FR-23, FR-27, FR-32, FR-33, FR-36, FR-37, FR-60
- **Source:** Owner; PM suggestion, accepted by owner

## UC-04: Take a costume out of rental
- **Primary actor:** Owner (A-01)
- **Preconditions:** A costume is lost, or damaged beyond repair.
- **Main flow:**
  1. Marks the costume as no longer available; it disappears from rental.
  2. For each booking of it: swap for another costume (with the customer's agreement), or cancel and return its booking fee.
  3. The shop sends MT-02.
- **Related:** FR-14, FR-15, FR-20, FR-21, BR-22
- **Source:** Owner

## UC-05: See new bookings and orders
- **Primary actor:** Owner (A-01)
- **Main flow:**
  1. Gets MT-04 on Viber, with an email copy.
  2. Opens the website and sees who booked or ordered what.
- **Related:** FR-17, FR-18, FR-22
- **Source:** Owner; PM suggestion, accepted by owner

## UC-06: Cancel or change a booking or order
- **Primary actor:** Customer (A-02)
- **Preconditions:** Costumes: before pickup. Knick-knacks: before collection (pickup) or sending (post).
- **Main flow:**
  1. Opens the booking or order (guest link, or account).
  2. Cancels the whole thing, or single costumes or items, or swaps a costume for one free the same day.
  3. Money and stock:
     - Costume: booking fee returned if canceled before midnight, when the booked day starts.
     - Online-paid knick-knacks: refunded in full; a whole post order also gets the delivery charge back (recalculated for single items).
     - Cash on delivery, whole order: prepayment returned.
     - Stock counts go back up.
  4. The shop sends MT-05.
- **Related:** FR-24–FR-26, FR-31, FR-54, FR-59, FR-60, BR-20, BR-32–BR-34, BR-44, BR-53
- **Source:** Owner; PM suggestion, accepted by owner

## UC-07: Return knick-knacks
- **Primary actor:** Customer (A-02); Owner (A-01)
- **Preconditions:** Returnable items, received within 14 days, no other open request on the order.
- **Main flow:**
  1. Requests a return of some or all items.
  2. The owner approves or rejects; the shop sends MT-06.
  3. The customer posts the items (paying the postage) or drops them off.
  4. When they arrive, the item price is returned (not the delivery charge).
  5. For cash-paid orders, including cash on delivery, the owner returns it in cash or by card transfer and marks it as returned.
- **Alternative flows:** Rejected: a new request can be sent.
- **Related:** FR-38, FR-39, FR-57, FR-59, BR-27, BR-37, BR-46
- **Source:** Owner; PM suggestion, accepted by owner

## UC-08: Change costume amounts and times
- **Primary actor:** Owner (A-01)
- **Main flow:**
  1. Changes the price, booking fee, deposit, pickup time or return time.
  2. New amounts apply to new bookings only; new times are shown from then on, with no message to earlier customers.
- **Related:** FR-30, FR-44, BR-18, BR-38
- **Source:** Owner; PM suggestion, accepted by owner

## UC-09: Enter a phone or messenger booking
- **Primary actor:** Owner (A-01)
- **Main flow:**
  1. A customer calls or writes in a messenger.
  2. The owner enters the booking on the website, where the same availability rules apply.
  3. The owner marks the fee as paid, or the shop sends a payment link (20-minute hold).
  4. MT-01 goes out either way.
- **Related:** FR-08, FR-41, FR-55, BR-01, BR-52
- **Source:** Owner; PM suggestion, accepted by owner

## UC-10: Handle pickup and return
- **Primary actor:** Owner (A-01)
- **Main flow:**
  1. The customer tries the costumes on; if one doesn't fit, the owner offers free costumes or the customer checks the website.
  2. The owner marks the booking picked up.
  3. When all costumes are back, the owner marks it finished.
- **Related:** FR-42, BR-06, BR-21, BR-35
- **Source:** Owner

## UC-11: Handle a knick-knack order
- **Primary actor:** Owner (A-01)
- **Main flow:**
  - Pickup: marks the order collected.
  - Post:
    1. Sends the parcel and marks it sent.
    2. The order becomes received when tracking shows the customer collected it.
    3. If the parcel comes back uncollected, marks it returned (keeping the prepayment for cash on delivery).
- **Related:** FR-43, FR-56, FR-60, BR-33, BR-36, BR-47, BR-53
- **Source:** Owner; PM suggestion, accepted by owner

## UC-12: Manage costumes and knick-knacks
- **Primary actor:** Owner (A-01)
- **Main flow:**
  - Adds and changes photos (up to six; the first is the cover) and descriptions.
  - Enters knick-knack prices, weights (required) and returnable marks.
  - Hides and shows costumes and knick-knacks.
  - Adds damage notes.
  - Cancels and refunds an order if a stock count was wrong.
- **Related:** FR-36, FR-38, FR-45–FR-50, FR-58
- **Source:** Owner; PM suggestion, accepted by owner
