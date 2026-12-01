# Business Processes
> **Status:** Draft
> **Completeness:** Complete

### BP-01: Booking costumes
- **Trigger:** A customer needs one or more costumes for a day.
- **Actors:** Customer (A-02), Owner (A-01), Payment service (A-05)
- **As-is steps:**
  1. The customer calls the owner and asks for a costume for a day. [Source: Owner]
  2. The owner checks the notebook to make sure no other customer has booked it that date. [Source: Owner]
  3. The owner writes the booking in the notebook. [Source: Owner]
- **To-be steps:**
  1. The customer picks a date in the filter or on a costume page whose calendar shows only that costume's free days; a filter date carries over. Bookings are possible from the same day up to two months ahead. They can also filter by category, age and child's height, or search. [Source: Owner; PM suggestion, accepted by owner]
  2. The customer chooses one or more costumes; the website shows the full price, deposit, pickup time and return time. [Source: Owner; Owner (confirmed from EX-01)]
  3. The customer gives a name and phone number (email optional), signs in or continues as a guest, and pays the booking fee for each costume online; the costumes are held for 20 minutes. [Source: Owner; Owner (confirmed from EX-01)]
  4. The shop sends MT-01 by Viber or SMS, with an email copy and a link to the booking. [Source: Owner; PM suggestion, accepted by owner]
  5. The owner gets MT-04 on Viber, with an email copy. [Source: PM suggestion, accepted by owner]
  - Bookings by phone or messenger: the owner enters them; the owner either marks the booking fee as paid, or the shop sends a payment link and holds the costumes for 20 minutes; MT-01 goes out either way. [Source: Owner; PM suggestion, accepted by owner]
- **Pain points:** The owner needs to check the notebook every time; customers have to call to ask; there's no nice website to order costumes. [Source: Owner]
- **Related:** BR-01, BR-05, BR-15, BR-18, BR-19, BR-28, BR-38, BR-40, BR-52, UC-01, UC-02, UC-09

### BP-02: Costume pickup and return
- **Trigger:** The booked day arrives.
- **Actors:** Customer (A-02), Owner (A-01)
- **As-is steps:**
  1. On the booked day, the customer comes to the owner's home and tries the costume on. [Source: Owner]
  2. If it fits, the customer pays the rest of the price, leaves a deposit and takes the costume. [Source: Owner]
  3. If it doesn't fit, the owner checks the other bookings and offers a free costume; if refused, the booking fee isn't returned. [Source: Owner]
  4. The next day, the customer brings it back; if it's fine, the owner returns the deposit. [Source: Owner]
- **To-be steps:**
  1. The customer comes after the pickup time and tries the costumes on. [Source: Owner]
  2. If a costume doesn't fit, the owner offers free costumes, or the customer checks the website; if they refuse a swap, that costume's booking fee isn't returned and the other costumes still go out. [Source: Owner]
  3. The customer pays the rest of the price and the deposit (the deposit stays outside the system); the owner marks the booking as picked up. From then on, it can't be cancelled or swapped. [Source: Owner; Owner (confirmed from EX-01); PM suggestion, accepted by owner]
  4. The next day, the customer brings the costumes back by the return time; once all are back, the owner marks the booking as finished. [Source: Owner; Owner (confirmed from EX-01)]
- **Alternative flows:**
  - No-show: counted automatically at the end of the booked day; the costume is free for others and the booking fee isn't returned. [Source: Owner; PM suggestion, accepted by owner]
  - Costume not brought back on time: the owner deals with it personally; the shop doesn't mark it as late. If it's still missing when the next customer's day comes, the owner offers them a swap or returns their booking fee. [Source: Owner]
  - One costume can't be given: the customer still gets the others. [Source: Owner]
- **Related:** BR-03, BR-06, BR-14, BR-16, BR-17, BR-21, BR-22, BR-35, BR-41, BR-43, UC-10

### BP-03: A costume is damaged, in repair or can't be rented
- **Trigger:** A costume is lost, damaged or needs repair. [Source: Owner]
- **Actors:** Owner (A-01), Customer (A-02)
- **As-is steps:**
  1. The owner tries to fix the costume. [Source: Owner]
  2. If it can't be fixed, the owner tells the customer who booked it and offers a swap; if refused, the owner returns the booking fee. [Source: Owner]
- **To-be steps:**
  1. The owner can add a damage note to the costume. [Source: Owner (confirmed from EX-01)]
  2. During a repair, the owner can hide the costume so customers don't see it and can't book it, then show it again; bookings it already has stay as they are. [Source: Owner]
  3. If it can't be fixed, the owner takes it out of rental. For each booking, the owner swaps (with agreement) or cancels and returns that costume's booking fee; the shop sends MT-02. [Source: Owner (confirmed from EX-01); Owner; Owner (confirmed)]
- **Related:** BR-07, BR-08, BR-22, BR-39, UC-04, UC-12

### BP-04: Selling knick-knacks
- **Trigger:** A customer wants knick-knacks.
- **Actors:** Customer (A-02), Owner (A-01), Post services (A-03), Payment service (A-05)
- **As-is steps:**
  1. A person sees the owner's candles in a Facebook group and calls or writes in a messenger. [Source: Owner]
  2. The owner checks availability or offers something else. [Source: Owner]
  3. The customer picks up at home and pays there, or pays by card transfer and the owner posts, or pays at the post office. [Source: Owner]
- **To-be steps:**
  1. The customer browses, filters or searches, and orders separately from any costume booking. [Source: Owner; PM suggestion, accepted by owner]
  2. Pickup, or post: the customer chooses the post service and enters the details it needs (within Ukraine), and a delivery charge is added automatically from the items' weights. [Source: Owner; PM suggestion, accepted by owner]
  3. The customer pays online (items held for 20 minutes), or chooses cash on collection. For cash on delivery by post, the customer first pays an online prepayment covering delivery both ways; it counts towards the total, and the rest is paid in cash at the post office. [Source: Owner; PM suggestion, accepted by owner]
  4. The counts go down; the shop sends MT-03 with an email copy and link; the owner gets MT-04. [Source: Owner (confirmed from EX-01); PM suggestion, accepted by owner]
  5. Pickup: the customer collects within 3 days of ordering and the owner marks the order collected; otherwise it's cancelled, the items go back on sale and a prepaid order is refunded. [Source: Owner; PM suggestion, accepted by owner]
  6. Post: the owner pays for and sends the parcel and marks it sent; the post service sends the tracking number; the order becomes received when tracking shows the customer collected it. [Source: Owner (confirmed); Owner; PM suggestion, accepted by owner]
- **Alternative flows:**
  - Parcel never collected: when it comes back, the owner marks the order returned and the items go back on sale. Card-paid items are refunded, but not the delivery charge. For cash on delivery, the owner keeps the prepayment. [Source: PM suggestion, accepted by owner; Owner]
  - Cash-on-delivery prepayment for a partial cancellation, or when it's more than the order total: TBD — see OQ-35
- **Related:** BR-04, BR-10, BR-13, BR-15, BR-23–BR-26, BR-36, BR-45, BR-47, BR-50, BR-53, UC-03, UC-11

### BP-05: Contacting customers and the owner
- **Trigger:** Someone needs to be told something.
- **Actors:** Owner (A-01), Customer (A-02), Messaging services (A-04)
- **As-is steps:**
  1. The owner calls, emails or, mostly, writes in a messenger. Email is rarely read. [Source: Owner]
- **To-be steps:**
  1. The shop messages customers by Viber or SMS, with an email copy: MT-01 after a costume booking, MT-02 when a booked costume has a problem, MT-03 after a knick-knack order, MT-05 after any cancellation, MT-06 with a return decision. [Source: Owner (confirmed); PM suggestion, accepted by owner; Owner]
  2. The shop notifies the owner of new bookings and orders with MT-04 on Viber, with an email copy. [Source: PM suggestion, accepted by owner]
  3. Changing the pickup or return times sends no message. [Source: PM suggestion, accepted by owner]
  4. The owner steps in for anything the system can't handle. [Source: Owner]
- **Related:** BR-12, BR-13, BR-31, FR-18–FR-21, FR-23, FR-59

### BP-06: Cancelling or changing a booking or order
- **Trigger:** A customer wants to cancel or change something.
- **Actors:** Customer (A-02), Payment service (A-05)
- **To-be steps:**
  1. Guests open the link from their message or email; customers with an account use their account. [Source: Owner; PM suggestion, accepted by owner]
  2. Before pickup, the customer cancels the whole booking or single costumes, or swaps a costume for one free on the same day. A costume cancelled before midnight, when the booked day starts, gets its booking fee back; later, it doesn't. [Source: Owner; PM suggestion, accepted by owner]
  3. Knick-knacks: pickup orders can be cancelled until collected, post orders (or single items) until sent. Card-paid items are refunded in full; a whole post order cancelled before sending also gets its delivery charge back, and for single items the charge is recalculated and the difference returned. A whole cash-on-delivery order cancelled before sending gets its prepayment back. Counts go back up. [Source: Owner (confirmed); Owner; PM suggestion, accepted by owner]
  4. The shop sends MT-05. [Source: PM suggestion, accepted by owner]
- **Related:** BR-20, BR-32–BR-34, BR-43, BR-44, BR-53, UC-06

### BP-07: Returning knick-knacks
- **Trigger:** A customer wants to return knick-knacks.
- **Actors:** Customer (A-02), Owner (A-01), Payment service (A-05)
- **To-be steps:**
  1. Within 14 days of receiving the order, the customer requests a return of some or all returnable items. [Source: Owner; Owner (confirmed from EX-01)]
  2. The owner approves or rejects; one open request per order; a new request is allowed after a rejection. The shop sends MT-06. [Source: Owner (confirmed from EX-01); PM suggestion, accepted by owner]
  3. The customer posts the items back, paying the postage, or drops them off at the owner's home. [Source: PM suggestion, accepted by owner; Owner]
  4. Once the items arrive, the item price is returned, but not the delivery charge. For cash-paid orders (including cash on delivery), the owner returns the money in cash or by card transfer and marks it as returned. [Source: Owner; PM suggestion, accepted by owner]
- **Related:** BR-27, BR-37, BR-46, UC-07

### BP-08: Online payments and refunds
- **Actors:** Customer (A-02), Owner (A-01), Payment service (A-05)
- **To-be steps:**
  1. While a customer pays, items are held for 20 minutes; unpaid bookings or orders are then cancelled. A customer who's paying keeps the amounts shown when they started. [Source: Owner; PM suggestion, accepted by owner]
  2. A payment arriving after cancellation is fully refunded and the owner is notified. [Source: Owner (confirmed from EX-01)]
  3. A failed refund is retried up to three more times, an hour apart, then flagged for the owner to send. [Source: PM suggestion, accepted by owner]
- **Related:** BR-28–BR-30, BR-51
