# Test Scenarios
> **Status:** Draft
> **Completeness:** Complete

Written at the owner's request. Each row checks documented rules with a concrete example; expected results come only from the linked rules.
Example values: booking fee 100 UAH, price 400 UAH, deposit D. Costume A is booked for 10 Dec unless stated otherwise. For post orders: a 200 UAH candle, delivery 70 UAH each way.

## A. Browsing and search
| ID | Situation | Expected result | Rules |
|----|-----------|-----------------|-------|
| TS-A01 | Customer opens the costume list without choosing a date | Every costume that isn't hidden or taken out; availability appears once a date is picked | FR-01, FR-05 |
| TS-A02 | Customer chooses 10 Dec | A isn't shown | FR-02, BR-01 |
| TS-A03 | Customer chooses 11 Dec (A's return day) | A is shown and bookable | BR-16 |
| TS-A04 | Filter "princess", age 5, height 115 cm | Only princess costumes whose ranges include age 5 and 115 cm | FR-03 |
| TS-A05 | Child's height equals a costume's maximum | Included | BR-48 |
| TS-A06 | Filters match nothing | No costumes shown | FR-03 |
| TS-A07 | Search for "elf" | Matching costumes and knick-knacks | FR-04 |
| TS-A08 | Costume B is hidden | B doesn't appear in lists, filters or search | FR-47 |
| TS-A09 | Costume C is taken out of rental | C doesn't appear anywhere | FR-14 |
| TS-A10 | A knick-knack's count is 0 | Shown as sold; can't be ordered | FR-05, BR-10 |
| TS-A11 | A knick-knack is hidden | Not shown; can't be ordered | FR-46 |
| TS-A12 | Customer opens a costume | Photos (first is cover), description, pieces, ranges, price, deposit, pickup and return times | FR-12, FR-29, FR-44, FR-45 |
| TS-A13 | Costume in "girls" and "princess" | Appears under both | FR-13 |
| TS-A14 | Customer filters costumes by category | Only costume categories offered; no knick-knacks appear | BR-09 |
| TS-A15 | Customer filters knick-knacks by category | Only knick-knacks in that category | FR-06 |
| TS-A16 | Customer opens the site on a phone | Ukrainian, hryvnias, bento grid lists | NFR-01, NFR-03, NFR-07, NFR-09 |
| TS-A17 | Customer picks 10 Dec in the filter, then opens a costume | 10 Dec is already selected; the calendar shows only that costume's free days | FR-02 |

## B. Booking costumes
| ID | Situation | Expected result | Rules |
|----|-----------|-----------------|-------|
| TS-B01 | Guest books free Costume E with name and phone, pays 100 by card | Confirmed; MT-01 by Viber with link; owner gets MT-04 on Viber plus email | FR-07, FR-11, FR-18, FR-19, FR-28 |
| TS-B02 | Same, signed in to an account | Booking appears in the account | FR-11, FR-26 |
| TS-B03 | Phone left empty | Booking can't be completed | BR-31 |
| TS-B04 | Name left empty | Booking can't be completed | BR-31 |
| TS-B05 | Customer gives an email address | MT-01 also arrives by email | FR-21 |
| TS-B06 | Customer gives no email | No email copy; link still in Viber or SMS | FR-21, FR-26 |
| TS-B07 | Customer has no Viber | MT-01 arrives by SMS | FR-21 |
| TS-B08 | Books E, F, G for one day | Pays 300; MT-01 shows 900 plus 3 × D due at pickup | BR-19, FR-28 |
| TS-B09 | Pays with Apple Pay or Google Pay | Accepted | D-25 |
| TS-B10 | Tries to book A for 10 Dec | Not possible | BR-01 |
| TS-B11 | Two customers try to book E for the same day at the same moment | Only the first to start paying gets it | BR-01, BR-28 |
| TS-B12 | Doesn't finish paying within 20 minutes | Booking cancelled; costumes free | BR-28 |
| TS-B13 | Card declined; pays successfully within 20 minutes | Booking confirmed | BR-28 |
| TS-B14 | Payment arrives after cancellation | Fully refunded; owner notified; booking not restored | BR-29 |
| TS-B15 | As B14, and someone else has since booked the costume | Late payer refunded; the other booking unaffected | BR-29 |
| TS-B16 | Owner changes the fee to 150 while a customer is paying | The customer pays 100, the fee shown when they started | BR-51 |
| TS-B17 | Booking at 100 exists; owner changes the fee to 150 | Existing booking keeps 100; new ones use 150 | BR-18 |
| TS-B18 | Customer wants a costume and a candle | Two separate orders | BR-15 |
| TS-B19 | Customer books for today | Allowed | BR-40 |
| TS-B20 | Customer tries to book more than two months ahead | Not possible | BR-40 |
| TS-B21 | Customer books a costume outside their child's age range | Allowed; filters only help | FR-03 |
| TS-B22 | Owner enters a phone booking for a free costume | Owner marks the fee as paid, or the shop sends a payment link (20-minute hold); MT-01 sent either way | FR-41, BR-52 |
| TS-B23 | Owner enters a booking for A on 10 Dec | Refused | FR-41, BR-01 |
| TS-B24 | Booking request arrives by messenger | Same as TS-B22 | FR-41 |

## C. Customers cancelling and changing
| ID | Situation | Expected result | Rules |
|----|-----------|-----------------|-------|
| TS-C01 | Guest opens the link from MT-01 or the email copy | Sees the booking; can cancel or swap | FR-26 |
| TS-C02 | Account holder opens the account | Sees all their bookings and orders | FR-26 |
| TS-C03 | Cancels a booking of A and B at 23:59 on 9 Dec | 200 returned; MT-05 | BR-20, BR-34, FR-59 |
| TS-C04 | Cancels at 00:01 on 10 Dec | Nothing returned; MT-05 | BR-20 |
| TS-C05 | Cancels only B on 8 Dec | 100 returned for B; A stays booked | BR-34 |
| TS-C06 | Cancels every costume one by one before midnight | Booking ends; each fee returned | BR-34 |
| TS-C07 | Swaps A for H, free on 10 Dec | Booking holds H; A becomes free on 10 Dec | FR-25 |
| TS-C08 | Opens the swap list | Only costumes free that day, not hidden or taken out | FR-25 |
| TS-C09 | Tries to cancel or swap after pickup | Not possible | BR-43 |
| TS-C10 | Cancels a card-paid pickup order before collection | Full refund; counts go back up | BR-33, BR-34 |
| TS-C11 | Cancels a cash pickup order | Nothing to refund; counts go back up | BR-33 |
| TS-C12 | Cancels one item of a card-paid pickup order | That item's money returned; count back up | BR-34 |
| TS-C13 | Cancels a whole card-paid post order before it's sent | Items and delivery charge refunded; MT-05 | BR-44 |
| TS-C14 | Cancels one item of a card-paid post order before it's sent | Item refunded; delivery charge recalculated, difference returned | BR-44 |
| TS-C15 | Tries to cancel a post order after it's sent | Not possible | BR-33 |
| TS-C16 | The refund for a cancellation fails | Three retries, an hour apart, then flagged | BR-30 |
| TS-C17 | Cancels a whole cash-on-delivery order before it's sent | The 140 prepayment is returned; counts back up; MT-05 | BR-44, BR-53 |

## D. Costume pickup and return
| ID | Situation | Expected result | Rules |
|----|-----------|-----------------|-------|
| TS-D01 | Customer comes on 10 Dec after 3 p.m.; costumes fit | Pays the rest and the deposit outside the system; owner marks picked up | BR-19, FR-42 |
| TS-D02 | Customer comes before 3 p.m. | The shop doesn't block it; times are for information | BR-38 |
| TS-D03 | A doesn't fit; customer accepts free H | Booking changed to H | BR-06, D-33, FR-25 |
| TS-D04 | A doesn't fit; customer refuses a swap | A's 100 kept; the other costumes go out | BR-14, BR-21 |
| TS-D05 | A is damaged just before pickup; customer refuses a swap | A's 100 returned; the other costumes go out | BR-14, BR-22 |
| TS-D06 | Customer doesn't come | No-show at the end of 10 Dec; 100 kept | BR-17, BR-41 |
| TS-D07 | All costumes back by 11 a.m. on 11 Dec | Owner marks finished | FR-42 |
| TS-D08 | 2 of 3 costumes back | Booking stays picked up until all are back; the shop doesn't mark the missing one as late | BR-35, BR-42 |
| TS-D09 | A not back; another customer booked A for 11 Dec | Owner offers them a swap or returns their 100 (MT-02) | BR-22, D-31 |
| TS-D10 | A never comes back | Owner deals with it personally and can take A out of rental | BR-35, FR-14 |
| TS-D11 | A comes back with repairable damage | Owner adds a damage note and can hide A; bookings stay | FR-47, FR-48 |
| TS-D12 | Repair isn't finished by a booked day | Owner offers a swap or cancels and returns the fee | BR-22 |
| TS-D13 | A comes back ruined | Owner takes A out of rental | BR-08 |
| TS-D14 | Owner keeps a deposit for damage | Nothing recorded in the shop | BR-19 |

## E. Owner's side
| ID | Situation | Expected result | Rules |
|----|-----------|-----------------|-------|
| TS-E01 | Takes out a costume with no bookings | It disappears | FR-14 |
| TS-E02 | Takes out a costume booked on 12 and 20 Dec | Each booking swapped (with agreement) or cancelled with 100 returned; MT-02 sent | FR-15 |
| TS-E03 | Hides a costume, later shows it | Not bookable while hidden; bookable again after | FR-47 |
| TS-E04 | Hides a knick-knack that has past orders | Past orders unaffected | FR-46 |
| TS-E05 | Changes the pickup time to 4 p.m. | Website and new confirmations show 4 p.m.; no message to earlier customers | FR-44 |
| TS-E06 | Adds six photos, then reorders them | The first photo is the cover | FR-45 |
| TS-E07 | Tries to add a seventh photo | Not possible | BR-49 |
| TS-E08 | Tries to save a knick-knack without a weight | Not possible | BR-50, FR-58 |
| TS-E09 | Changes a returnable mark after an order | That order keeps the old mark | BR-51 |
| TS-E10 | Finds a stock count was wrong after an order | Cancels and refunds the order | FR-50 |
| TS-E11 | Any cancellation happens | Change history records who, when and why | FR-49 |
| TS-E12 | Signs in on the phone, then on a computer | Same tasks available on both | FR-22, NFR-02 |
| TS-E13 | A new booking or order arrives | MT-04 on Viber, plus email | FR-18 |
| TS-E14 | A refund is flagged | Owner sends it through the payment service | BR-30 |

## F. Knick-knack orders
| ID | Situation | Expected result | Rules |
|----|-----------|-----------------|-------|
| TS-F01 | Pickup order, card | Paid; counts down; MT-03; owner notified | FR-09, FR-32 |
| TS-F02 | Pickup order, cash | No online payment; MT-03 shows cash | FR-32 |
| TS-F03 | Post order by Nova Post, card | Delivery charge calculated automatically; total = items + delivery (270); paid online | FR-36, BR-25 |
| TS-F04 | Post order, cash on delivery | Pays a 140 prepayment online (delivery both ways); total 270; pays the remaining 130 in cash at the post office | BR-23, BR-25, BR-53, FR-60 |
| TS-F05 | Post order by Ukrposhta or Meest Express | Same, with that service's rates | FR-10 |
| TS-F06 | Delivery address outside Ukraine | Not possible | BR-26 |
| TS-F07 | Delivery details missing | Order can't be completed | FR-10 |
| TS-F08 | Orders more than are in stock | Not possible | BR-10 |
| TS-F09 | Two customers order the last item at once | Only one order goes through | BR-10 |
| TS-F10 | Online payment not finished within 20 minutes | Order cancelled; counts back up | BR-28 |
| TS-F11 | Pickup order placed Monday 10:00, not collected | Cancelled Thursday 10:00; back on sale; card refunded | BR-24, BR-45 |
| TS-F12 | Pickup order collected on day 2 | Owner marks collected; return window starts | FR-43 |
| TS-F13 | Owner sends a post order | Pays for the parcel, marks it sent; post service sends tracking; no second shop message | FR-43, BR-13 |
| TS-F14 | Customer collects the parcel | Tracking marks it received; return window starts | FR-43 |
| TS-F15 | Card-paid parcel never collected and comes back | Owner marks it returned; items back on sale; item price refunded, delivery charge not | BR-47 |
| TS-F16 | Any order | No tax or discounts applied | BR-25 |
| TS-F17 | Cash-on-delivery parcel never collected and comes back | Owner marks it returned; items back on sale; owner keeps the 140 prepayment | BR-47, BR-53 |
| TS-F18 | Cash-on-delivery prepayment not paid within 20 minutes | Order cancelled; counts back up | BR-28, BR-53 |

## G. Returns
| ID | Situation | Expected result | Rules |
|----|-----------|-----------------|-------|
| TS-G01 | Returnable item, request on day 10 | Approved (MT-06); customer posts it back, paying postage; item price returned when it arrives, not the delivery charge | BR-27, BR-37, BR-46 |
| TS-G02 | Request on day 15 | Not possible | BR-27 |
| TS-G03 | Non-returnable item | Can't be chosen | FR-38 |
| TS-G04 | Returns 1 of 3 items | Only that item's price returned | BR-27 |
| TS-G05 | Tries to return more than ordered | Not possible | BR-27 |
| TS-G06 | Second request while one is open | Refused | BR-27 |
| TS-G07 | New request after a rejection | Allowed | BR-27 |
| TS-G08 | Items dropped off at the owner's home | Owner marks them received; money returned | BR-37 |
| TS-G09 | Approved, but items never arrive | No money returned | BR-27 |
| TS-G10 | Return of a pickup order | 14 days counted from collection | BR-27 |
| TS-G11 | Return of a cash-paid order (pickup or cash on delivery) | Owner returns the item price in cash or by card transfer and marks it returned; delivery charge not returned | BR-46 |
| TS-G12 | The return refund fails | Three retries, then flagged | BR-30 |

## H. Messages
| ID | Situation | Expected result | Rules |
|----|-----------|-----------------|-------|
| TS-H01 | Costume booking | MT-01 | FR-19 |
| TS-H02 | Problem with a booked costume | MT-02 | FR-20 |
| TS-H03 | Knick-knack order | MT-03 only; nothing more for post orders | FR-23, BR-13 |
| TS-H04 | Customer cancels / return request decided | MT-05 / MT-06 | FR-59 |
