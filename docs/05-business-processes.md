# Business Processes
> **Status:** Draft
> **Completeness:** Complete

### BP-01: Booking costumes
- **Trigger:** A customer needs one or more costumes for a day.
- **Actors:** Customer ([A-02](03-actors-and-users.md)), Owner ([A-01](03-actors-and-users.md)), Payment service ([A-05](03-actors-and-users.md))
- **As-is steps:**
  1. The customer calls the owner and asks for a costume for a day.
  2. The owner checks the notebook to make sure no other customer has booked it that date.
  3. The owner writes the booking in the notebook.
- **To-be steps:**
  1. The customer picks a date:
     - in the filter, or on a costume page whose calendar shows only that costume's free days;
     - a filter date carries over;
     - from the same day up to two months ahead.
     - Filters: category, age, child's height; search is also available.
  2. The customer chooses one or more costumes; the website shows the full price, deposit, pickup time and return time.
  3. The customer gives a name and phone number (email optional), signs in or continues as a guest, and pays the booking fee for each costume online; the costumes are held for 20 minutes.
  4. The shop sends [MT-01](08-functional-requirements.md) with a link to the booking; the owner gets [MT-04](08-functional-requirements.md).
- **Alternative flows:**
  - Phone or messenger booking: the owner enters it and either marks the booking fee as paid, or the shop sends a payment link and holds the costumes for 20 minutes; [MT-01](08-functional-requirements.md) goes out either way.
- **Source:** Owner; PM suggestion, accepted by owner
- **Related:** [BR-01, BR-05, BR-15, BR-18, BR-19, BR-28, BR-38, BR-40, BR-52](06-business-rules.md), [UC-01, UC-02, UC-09](07-use-cases.md)

### BP-02: Costume pickup and return
- **Trigger:** The booked day arrives.
- **Actors:** Customer ([A-02](03-actors-and-users.md)), Owner ([A-01](03-actors-and-users.md))
- **As-is steps:**
  1. On the booked day, the customer comes to the owner's home and tries the costume on.
  2. If it fits, the customer pays the rest of the price, leaves a deposit and takes the costume.
  3. If it doesn't fit, the owner checks the other bookings and offers a free costume; if refused, the booking fee isn't returned.
  4. The next day, the customer brings it back; if it's fine, the owner returns the deposit.
- **To-be steps:**
  1. The customer comes after the pickup time and tries the costumes on.
  2. If a costume doesn't fit, the owner offers costumes free that day, or the customer checks the website; if they refuse a swap, that costume's booking fee isn't returned.
  3. The customer pays the rest of the price and the deposit (the deposit stays outside the system); the owner marks the booking as picked up. From then on, it can't be cancelled or swapped.
  4. The next day, the customer brings the costumes back by the return time; once all are back, the owner marks the booking as finished.
- **Alternative flows:**
  - No-show: counted automatically at the end of the booked day; the costume becomes free for others and the booking fee isn't returned.
  - Costume not returned on time: the owner handles it personally; the shop doesn't mark it as late. If it's still missing on the next customer's day, the owner offers them a swap or returns their booking fee.
  - One costume can't be given: the customer still gets the others.
- **Source:** Owner; PM suggestion, accepted by owner
- **Related:** [BR-03, BR-06, BR-14, BR-16, BR-17, BR-21, BR-22, BR-35, BR-41, BR-43](06-business-rules.md), [UC-10](07-use-cases.md)

### BP-03: A costume is damaged, in repair or can't be rented
- **Trigger:** A costume is lost, damaged or needs repair.
- **Actors:** Owner ([A-01](03-actors-and-users.md)), Customer ([A-02](03-actors-and-users.md))
- **As-is steps:**
  1. The owner tries to fix the costume.
  2. If it can't be fixed, the owner tells the customer who booked it and offers a swap; if refused, the owner returns the booking fee.
- **To-be steps:**
  1. The owner can add a damage note to the costume.
  2. During a repair, the owner can hide the costume so customers can't see or book it, then show it again; its existing bookings stay as they are.
  3. If it can't be fixed, the owner takes it out of rental. For each upcoming booking, the owner swaps it (with the customer's agreement) or cancels it and returns that costume's booking fee; the shop sends [MT-02](08-functional-requirements.md).
- **Source:** Owner;
- **Related:** [BR-07, BR-08, BR-22, BR-39](06-business-rules.md), [UC-04, UC-12](07-use-cases.md)

### BP-04: Selling knick-knacks
- **Trigger:** A customer wants knick-knacks.
- **Actors:** Customer ([A-02](03-actors-and-users.md)), Owner ([A-01](03-actors-and-users.md)), Post services ([A-03](03-actors-and-users.md)), Payment service ([A-05](03-actors-and-users.md))
- **As-is steps:**
  1. A person sees the owner's candles in a Facebook group and calls or writes in a messenger.
  2. The owner checks availability or offers something else.
  3. The customer picks up at home and pays there, or pays by card transfer and the owner posts, or pays at the post office.
- **To-be steps:**
  1. The customer browses, filters or searches, and orders separately from any costume booking.
  2. The customer chooses pickup or post. For post, the customer chooses the post service and enters the details it needs (within Ukraine); a delivery charge is added automatically from the items' weights.
  3. The customer pays online (items held for 20 minutes), or in cash:
     - **Pickup:** cash on collection.
     - **Post:** cash on delivery, after an online prepayment covering delivery both ways; the prepayment counts toward the total, and the rest is paid at the post office.
  4. Stock decreases; the shop sends [MT-03](08-functional-requirements.md) with a link to the order; the owner gets [MT-04](08-functional-requirements.md).
  5. Pickup: the customer collects within 3 days of ordering and the owner marks the order collected; otherwise it's cancelled, the items go back on sale and a prepaid order is refunded.
  6. Post: the owner pays for and sends the parcel and marks it sent; the post service sends the tracking number; the order becomes received when tracking shows the customer collected it.
- **Alternative flows:**
  - Parcel never collected: when it comes back, the owner marks the order returned and the items go back on sale. Card-paid items are refunded, but not the delivery charge; for cash on delivery, the owner keeps the prepayment.
  - Cash-on-delivery prepayment for a partial cancellation, or when it exceeds the order total: TBD, see [OQ-35](open-questions.md).
- **Source:** Owner; PM suggestion, accepted by owner
- **Related:** [BR-04, BR-10, BR-13, BR-15, BR-23–BR-26, BR-36, BR-45, BR-47, BR-50, BR-53](06-business-rules.md), [UC-03, UC-11](07-use-cases.md)

### BP-05: Contacting customers and the owner
- **Trigger:** Someone needs to be told something.
- **Actors:** Owner ([A-01](03-actors-and-users.md)), Customer ([A-02](03-actors-and-users.md)), Messaging services ([A-04](03-actors-and-users.md))
- **As-is steps:**
  1. The owner calls, emails or, mostly, writes in a messenger. Email is rarely read.
- **To-be steps:**
  1. The shop messages customers by Viber or SMS, with an email copy:
     - [MT-01](08-functional-requirements.md): after a costume booking;
     - [MT-02](08-functional-requirements.md): when a booked costume has a problem;
     - [MT-03](08-functional-requirements.md): after a knick-knack order;
     - [MT-05](08-functional-requirements.md): after any cancellation;
     - [MT-06](08-functional-requirements.md): with a return decision.
  2. The shop notifies the owner of new bookings and orders with [MT-04](08-functional-requirements.md) on Viber, with an email copy.
  3. Changing the pickup or return times sends no message.
- **Source:** Owner; Owner (confirmed); PM suggestion, accepted by owner
- **Related:** [BR-12, BR-13, BR-31](06-business-rules.md), [FR-18–FR-21, FR-23, FR-59](08-functional-requirements.md)

### BP-06: Cancelling or changing a booking or order
- **Trigger:** A customer wants to cancel or change something.
- **Actors:** Customer ([A-02](03-actors-and-users.md)), Payment service ([A-05](03-actors-and-users.md))
- **To-be steps:**
  1. Guests open the link from their message or email; customers with an account use their account.
  2. Costumes, before pickup: the customer cancels the whole booking or single costumes, or swaps a costume for one free on the same day. Cancelling a costume before the booked day starts (midnight) refunds its booking fee; later, it doesn't.
  3. Knick-knacks:
     - Pickup orders can be cancelled until collected; post orders (or single items) until sent.
     - Card-paid items are refunded in full.
     - Whole post order cancelled before sending: the delivery charge is refunded too. Single items: the charge is recalculated and the difference refunded.
     - Whole cash-on-delivery order cancelled before sending: the prepayment is refunded.
     - Stock is restored.
  4. The shop sends [MT-05](08-functional-requirements.md).
- **Source:** Owner; Owner (confirmed); PM suggestion, accepted by owner
- **Related:** [BR-20, BR-32–BR-34, BR-43, BR-44, BR-53](06-business-rules.md), [UC-06](07-use-cases.md)

### BP-07: Returning knick-knacks
- **Trigger:** A customer wants to return knick-knacks.
- **Actors:** Customer ([A-02](03-actors-and-users.md)), Owner ([A-01](03-actors-and-users.md)), Payment service ([A-05](03-actors-and-users.md))
- **To-be steps:**
  1. Within 14 days of receiving the order, the customer requests a return of some or all returnable items.
  2. The owner approves or rejects; one open request per order; a new request is allowed after a rejection. The shop sends [MT-06](08-functional-requirements.md).
  3. The customer posts the items back, paying the postage, or drops them off at the owner's home.
  4. Once the items arrive, the item price is refunded, but not the delivery charge. For cash-paid orders (including cash on delivery), the owner returns the money in cash or by card transfer and marks it as returned.
- **Source:** Owner; PM suggestion, accepted by owner
- **Related:** [BR-27, BR-37, BR-46](06-business-rules.md), [UC-07](07-use-cases.md)

### BP-08: Online payments and refunds
- **Trigger:** A customer pays online, or a refund is due.
- **Actors:** Customer ([A-02](03-actors-and-users.md)), Owner ([A-01](03-actors-and-users.md)), Payment service ([A-05](03-actors-and-users.md))
- **To-be steps:**
  1. While a customer pays, items are held for 20 minutes; unpaid bookings or orders are then cancelled. A customer who's paying keeps the amounts shown when they started.
  2. A payment arriving after cancellation is fully refunded and the owner is notified.
  3. A failed refund is retried up to three more times, an hour apart, then flagged for the owner to send.
- **Source:** Owner; PM suggestion, accepted by owner
- **Related:** [BR-28–BR-30, BR-51](06-business-rules.md)
