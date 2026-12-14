# Functional Requirements
> **Status:** Approved
> **Completeness:** Complete, except FR-60 (TBD)

Priority: the owner has not prioritized requirements.

UC → [07-use-cases.md](07-use-cases.md).

| ID | Requirement | Related UC | Source |
|----|-------------|------------|--------|
| FR-01 | The website shows all costumes for rent. | UC-01 | Owner |
| FR-02 | Customers pick a date in the filter or in the costume-page calendar, which shows only that costume's free days; the filter date carries over to the costume page. | UC-01 | Owner; PM suggestion, accepted by owner |
| FR-03 | Customers can filter costumes by category, age and the child's height. | UC-01 | Owner |
| FR-04 | Customers can search for costumes and knick-knacks. | UC-01, UC-03 | Owner (confirmed) |
| FR-05 | Item lists show which costumes are free on the chosen day and which knick-knacks are sold out. | UC-01, UC-03 | Owner |
| FR-06 | Customers can filter knick-knacks by category. | UC-03 | Owner |
| FR-07 | Customers can book one or more costumes for a chosen day. | UC-02 | Owner |
| FR-08 | No double booking of a costume on a date; booking for the day it comes back is allowed. | UC-02, UC-09 | Owner |
| FR-09 | Customers order knick-knacks for pickup or post, separately from costume bookings. | UC-03 | Owner (confirmed); PM suggestion, accepted by owner |
| FR-10 | For post, the customer chooses Nova Post, Ukrposhta or Meest Express and enters the details it needs; Ukraine only. | UC-03 | Owner |
| FR-11 | Customers can book and order with an account or as a guest. | UC-02, UC-03 | Owner (confirmed) |
| FR-12 | Each costume shows its pieces. | UC-01 | Owner (confirmed) |
| FR-13 | Items can be in several categories from separate sets. | UC-01, UC-03 | Owner (confirmed) |
| FR-14 | The owner can take a costume out of rental; customers no longer see or book it. | UC-04 | Owner (confirmed) |
| FR-15 | For each affected booking, the owner swaps (with agreement) or cancels and returns that costume's booking fee. | UC-04 | Owner (confirmed) |
| FR-16 | Knick-knack counts go down when ordered and back up when canceled. | UC-03 | Owner (confirmed) |
| FR-17 | The owner sees who booked or ordered what. | UC-05 | Owner |
| FR-18 | The owner gets MT-04 by email for each new booking or order. | UC-05 | Owner; PM suggestion, accepted by owner; Changed with the owner, 2026-12-03: email only, no Viber/SMS |
| FR-19 | The shop sends MT-01 right after costumes are booked. | UC-02 | Owner (confirmed); PM suggestion, accepted by owner |
| FR-20 | The shop sends MT-02 when a booked costume has a problem and a swap is proposed. | UC-04 | Owner (confirmed) |
| FR-21 | Customer messages go by email. | UC-02, UC-03, UC-04 | PM suggestion, accepted by owner; Owner; Changed with the owner, 2026-12-03: email only, no Viber/SMS |
| FR-22 | The owner manages the shop with one sign-in. | UC-05 | Owner (confirmed) |
| FR-23 | The shop sends MT-03 right after a knick-knack order; no second message for post. | UC-03 | PM suggestion, accepted by owner |
| FR-24 | Customers cancel whole bookings or orders or single costumes or items: costumes before pickup, pickup orders until collected, post orders until sent. | UC-06 | Owner; PM suggestion, accepted by owner; Owner (confirmed) |
| FR-25 | Before pickup, customers can swap a booked costume for one free the same day. | UC-06 | PM suggestion, accepted by owner |
| FR-26 | Guests get a link to see and change bookings and orders: by email, and on the confirmation screen after they pay or place a cash order; account holders use their account. | UC-06 | Owner; PM suggestion, accepted by owner |
| FR-27 | Customers give a name, phone number and email; only a booking the owner enters may have no email (BR-31). | UC-02, UC-03 | Owner (confirmed) |
| FR-28 | The booking fee is per costume and paid online at booking. | UC-02 | Owner |
| FR-29 | The website shows the full costume price and deposit for information. | UC-01 | Owner (confirmed) |
| FR-30 | The owner can change the costume price, booking fee and deposit; changes apply to new bookings only. | UC-08 | Owner (confirmed) |
| FR-31 | A costume canceled before the booked day starts (midnight) gets its booking fee back, otherwise not; canceled online-paid knick-knacks are refunded in full. | UC-06 | Owner; PM suggestion, accepted by owner |
| FR-32 | Knick-knacks are paid by card, Apple Pay or Google Pay online, or in cash on collection at the owner's home or the post office (cash at the post office with the prepayment in FR-60). | UC-03 | Owner |
| FR-33 | Items are held for 20 minutes during online payment; unpaid bookings or orders are then canceled. | UC-02, UC-03 | Owner |
| FR-34 | A late payment after cancellation is fully refunded; the owner gets MT-07. | — | Owner (confirmed) |
| FR-35 | A failed refund is retried up to three more times, an hour apart, then flagged; the owner gets MT-08. | — | PM suggestion, accepted by owner |
| FR-36 | The delivery charge is calculated automatically from the post service's rates, using weights the owner enters. | UC-03, UC-12 | Owner |
| FR-37 | Pickup orders not collected within 3 days of ordering are canceled, items go back on sale, and online-paid orders are refunded. | UC-03 | Owner; PM suggestion, accepted by owner |
| FR-38 | The owner marks each knick-knack returnable or not. | UC-07, UC-12 | Owner |
| FR-39 | Customers can request a return within 14 days of receiving the order; the owner approves or rejects; the item price is returned when the items arrive. | UC-07 | Owner (confirmed) |
| FR-40 | On a no-show, the costume becomes available to others; the booking fee isn't returned. | — | Owner |
| FR-41 | The owner can enter bookings that come in by phone or messenger. | UC-09 | Owner |
| FR-42 | The owner marks bookings as picked up and finished. | UC-10 | Owner (confirmed) |
| FR-43 | The owner marks pickup orders collected and post orders sent; post orders are marked sent, and later received once the customer has collected the parcel. | UC-11 | Owner (confirmed); Owner; Changed 2026-12-11: no automatic tracking, the owner marks received |
| FR-44 | The website and MT-01 show the pickup time (after 3 p.m.) and return time (until 11 a.m.), which the owner can change. | UC-01, UC-08 | Owner; PM suggestion, accepted by owner |
| FR-45 | Each costume and knick-knack has up to six photos (the first is the cover) and a description, managed by the owner. | UC-12 | Owner; PM suggestion, accepted by owner |
| FR-46 | The owner can hide a knick-knack without deleting it and show it again. | UC-12 | Owner (confirmed) |
| FR-47 | The owner can hide a costume so customers don't see it and can't book it, then show it again; its existing bookings stay as they are. | UC-12 | Owner |
| FR-48 | The owner can add a damage note to a costume. | UC-12 | Owner (confirmed) |
| FR-49 | The shop records every change to bookings, orders and return requests: what, who, when and why. | — | Owner (confirmed) |
| FR-50 | The owner can cancel and refund an order when a stock count turns out wrong. | UC-12 | Owner (confirmed) |
| FR-51 | Bookings are accepted from the same day up to two months ahead. | UC-02 | Owner |
| FR-52 | Bookings not picked up become no-shows automatically at the end of the booked day. | — | PM suggestion, accepted by owner |
| FR-54 | The delivery charge is returned when a whole post order is canceled before sending, and recalculated when single items are canceled. | UC-06 | Owner; PM suggestion, accepted by owner |
| FR-55 | For bookings the owner enters, the owner marks the fee as paid or has the shop send a payment link. | UC-09 | Owner; PM suggestion, accepted by owner |
| FR-56 | The owner can mark an uncollected parcel as returned; items go back on sale; online-paid items are refunded, and for cash on delivery the prepayment is kept. | UC-11 | PM suggestion, accepted by owner; Owner |
| FR-57 | The owner can record money returned personally for cash-paid returns. | UC-07 | PM suggestion, accepted by owner |
| FR-58 | A knick-knack can't be saved without a weight. | UC-12 | Owner |
| FR-59 | The shop sends MT-05 on every cancellation and MT-06 on every return decision. A website booking or order canceled before it was paid gets no MT-05, unless the owner canceled it. | UC-06, UC-07 | PM suggestion, accepted by owner; Changed with the owner, 2026-12-08 |
| FR-60 | For cash on delivery by post, the customer pays an online prepayment covering delivery both ways when ordering; it counts toward the total and the rest is paid in cash at the post office. A whole order canceled before sending gets the prepayment back. Partial cancellations and a prepayment larger than the total: TBD. | UC-03, UC-06, UC-11 | Owner; PM suggestion, accepted by owner |

## Message texts
[Source: PM suggestion, accepted by owner] Customer messages are in Ukrainian; {…} parts are filled in automatically; delivery per FR-21.

**MT-01: Costume booking confirmation (FR-19)**
Вітаємо, {ім'я}! Бронювання підтверджено: {костюми} на {дата}. Забрати можна після {час отримання} за адресою {адреса}, повернути — наступного дня до {час повернення}. При отриманні: решта вартості {сума} грн і застава {застава} грн. Переглянути чи змінити бронювання: {посилання}

**MT-02: Problem with a booked costume (FR-20)**
Вітаємо, {ім'я}! На жаль, костюм «{костюм}» на {дата} недоступний. Оберіть інший вільний костюм на цей день за посиланням або напишіть нам: {посилання}. Якщо заміна не підійде, ми повернемо плату за бронювання цього костюма.

**MT-03: Knick-knack order confirmation (FR-23)**
Вітаємо, {ім'я}! Замовлення №{номер} прийнято: {товари}, разом {сума} грн ({спосіб оплати}). {Самовивіз: забрати протягом 3 днів за адресою {адреса}. | Доставка: {служба}, {відділення}; номер для відстеження надішле служба доставки.} Переглянути чи змінити замовлення: {посилання}

**MT-04: Owner notifications (FR-18)**
Нове бронювання: {костюми} на {дата} — {ім'я}, {телефон}
Нове замовлення №{номер}: {товари}, {самовивіз/доставка} — {ім'я}, {телефон}. [Доставка:] Надіслати: {служба}, {місто, відділення}; отримувач {ім'я, телефон, або «той самий»}

**MT-05: Cancellation confirmed (FR-59)**
Вітаємо, {ім'я}! Скасування підтверджено: {що скасовано}. {Повернемо {сума} грн на вашу картку. | Повернення коштів не передбачено.} Переглянути: {посилання}

**MT-06: Return request decision (FR-59)**
Вітаємо, {ім'я}! Запит на повернення за замовленням №{номер} {схвалено: надішліть товари поштою за свій рахунок або принесіть за адресою {адреса}; гроші повернемо, щойно вони надійдуть. | відхилено: {причина}.}

**MT-07: Late payment refunded (FR-34)**
Оплата {сума} грн від {ім'я}, {телефон} надійшла після скасування ({що скасовано}) і повернута автоматично.

**MT-08: Refund failed (FR-35)**
Не вдалося повернути {сума} грн для {ім'я}, {телефон} ({за що}) після 4 спроб. Поверніть кошти вручну.

### English meaning (for reference)
- **MT-01:** Hi {name}! Your booking is confirmed: {costumes} for {date}. Pick up after {pickup time} at {address}, return by {return time} the next day. At pickup: the rest of the price, {amount} UAH, and a deposit of {deposit} UAH. View or change your booking: {link}
- **MT-02:** Hi {name}! Unfortunately, "{costume}" isn't available for {date}. Choose another free costume for that day using the link, or message us: {link}. If a swap doesn't suit you, we'll return this costume's booking fee.
- **MT-03:** Hi {name}! Order No. {number} received: {items}, total {amount} UAH ({payment method}). {Pickup: collect within 3 days at {address}. | Delivery: {post service}, {branch}; the post service will send the tracking number.} View or change your order: {link}
- **MT-04:** New booking: {costumes} for {date} — {name}, {phone} / New order No. {number}: {items}, {pickup/post} — {name}, {phone}. [Post:] Send to: {post service}, {city, branch}; recipient {name, phone, or "same"}
- **MT-05:** Hi {name}! Cancellation confirmed: {what}. {We'll return {amount} UAH to your card. | No refund applies.} View: {link}
- **MT-06:** Hi {name}! Your return request for order No. {number} {is approved: post the items at your own cost or bring them to {address}; we'll return the money once they arrive. | is rejected: {reason}.}
- **MT-07:** A payment of {amount} UAH from {name}, {phone} arrived after cancellation ({what}) and was refunded automatically.
- **MT-08:** Refund of {amount} UAH to {name}, {phone} ({what for}) failed after 4 attempts. Return the money personally.
