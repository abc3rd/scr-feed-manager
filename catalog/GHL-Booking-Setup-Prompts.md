# SCR Booking & Scheduling — Paste-Ready GHL Prompts

Business: Sweet Cypress Ranch (SCR) — feed, hay, bedding, trailers, Weather King sheds.
Two locations: LaBelle (S Bridge St, 863-517-2079, open 8–6 Mon–Sat) and Fort Myers (11480 Palm Beach Blvd, 239-690-0229, open 8–6 seven days). Delivery days: Tuesday and Friday, 6:00 PM order cutoff.

Where each prompt goes:
- Prompts 1–3 → GHL → Automation → Workflows → "Create with AI" (Workflow AI Builder)
- Prompt 4 → GHL → Sites → AI Studio
- Prompt 1 can also be done by hand in Calendars if the AI output needs cleanup.

---

## PROMPT 1 — Booking calendar suite (paste into Workflow AI Builder or follow in Calendars)

Create a calendar group called "SCR Reservations" containing these five calendars. Business timezone America/New_York. All calendars: 30-minute slot increments, 24-hour advance booking minimum, 7-day booking window maximum, buffer 30 minutes between appointments, auto-confirm OFF (staff confirm manually), collect name + phone + email + location preference on the booking form.

1. "Feed & Hay Delivery — LaBelle": slot-based calendar, Tuesday and Friday only, 8:00 AM–5:30 PM. Appointment type: delivery drop-off. Custom form fields: delivery address, gate/access notes, order number (optional).
2. "Feed & Hay Delivery — Fort Myers": same rules as LaBelle, Tuesday and Friday only.
3. "Shed Delivery & Setup": Monday–Saturday, 8:00 AM–4:00 PM, 3-hour appointment blocks. Custom fields: delivery address, building size/model, site access notes (gate width, overhead lines, clearance).
4. "Trailer Rental": daily-duration calendar, customers pick a start date; staff set the return date at confirmation. Custom fields: trailer type needed (horse/livestock/utility), tow vehicle, driver's license confirmation checkbox.
5. "Equipment Rental Reservation": date-selection calendar. Custom fields: equipment type, number of days, jobsite address.

Assign all calendars to staff at both locations. Send staff notification to the store phone for the location selected.

---

## PROMPT 2 — Booking confirmation + reminder workflow (paste into Workflow AI Builder)

Build a workflow named "SCR Booking Confirmations". Trigger: Appointment Status = Confirmed, in any calendar in the SCR Reservations group.

Steps:
1. Immediately send SMS to customer: "SCR here — you're booked for {{appointment.date}} at {{appointment.time}} ({{appointment.calendar}}). Reply C to confirm or R to reschedule. Questions? LaBelle 863-517-2079 / Fort Myers 239-690-0229."
2. Send email confirmation with the same details plus the store address for the location booked.
3. Send internal SMS to staff: customer name, phone, calendar, date/time, and any custom field answers.
4. Wait until 24 hours before the appointment → send SMS reminder with reply-to-reschedule option.
5. Wait until 1 hour before → send final SMS reminder.
6. If appointment status changes to No-Show → send SMS: "We missed you today. Reply R to rebook or call us." and notify staff.
7. If appointment status changes to Cancelled → free the slot, notify staff, tag the contact "booking-cancelled".
8. One day after a completed appointment → send SMS asking for a Google review of the location they visited.

Add the tag "scr-booking" to every contact who books.

---

## PROMPT 3 — Rental reservation with deposit (paste into Workflow AI Builder)

Build a workflow named "SCR Rental Reservation". Trigger: Form submitted on the rental booking form (trailer or equipment).

Steps:
1. Create or update the contact; tag "rental-request".
2. Create an Opportunity in pipeline "Rentals", stage "Requested", with the requested dates and equipment in the opportunity name.
3. Send SMS to staff: "Rental request — {{contact.name}}, {{form.equipment_type}}, {{form.start_date}}. Approve or decline in pipeline."
4. When the opportunity moves to stage "Approved": send the customer a Shopify payment link for the deposit (use the store's standard deposit link), SMS + email: "Your rental is approved for {{form.start_date}}. Reserve it with the deposit: [payment link]."
5. Wait up to 24 hours for payment. If unpaid → SMS reminder; after 48 hours move opportunity to "Expired" and release the dates.
6. When payment is received → move opportunity to "Reserved", send confirmation with pickup/return instructions and the store address.
7. Day before start date → SMS reminder with pickup time window.
8. Day before return date → SMS reminder of return time and condition requirements.
9. If return date passes with no staff check-in → move to "Overdue", SMS customer, alert staff.

---

## PROMPT 4 — Booking page (paste into AI Studio)

Build a page called "SCR Reservations" for the SCR site. Clean farm-store style: white background, dark green headings, high-contrast buttons. Header: "Reserve with Sweet Cypress Ranch" and subline "Delivery, shed setup, trailer and equipment rentals — pick a date and we'll confirm by text."

Sections, stacked:
1. Delivery — short copy "Feed and hay delivered Tuesday and Friday. Order by 6 PM the day before." Embed the Feed & Hay Delivery calendars with a LaBelle / Fort Myers toggle.
2. Shed Delivery & Setup — copy "Free delivery and setup within 50 miles on Weather King buildings." Embed the Shed Delivery & Setup calendar.
3. Trailer & Equipment Rentals — copy "Reserve your dates. A deposit holds your reservation." Embed the Trailer Rental and Equipment Rental calendars.
4. Footer: both store addresses and phone numbers, hours (LaBelle 8–6 Mon–Sat, Fort Myers 8–6 seven days).

Mobile-first. Every calendar embed full-width on phones. No placeholder text.

---

## Getting the Facebook data in

Facebook does not allow automated scraping of pages — the practical routes:

1. Fastest: open each Facebook page (SCR, Weather King Sheds) on desktop → About section → copy all text → paste it to me. Then scroll the page's Posts and Photos sections, screenshot anything with prices or sale info, and drop the screenshots here — I'll read them and merge everything into the catalog.
2. Full export: Meta Business Suite → Settings → Download your information → select the Page → posts and photos. Send me the export file.
3. Anything with a current price or sale: screenshot it. Prices change; screenshots are the source of truth for "current".

## Import map (where the catalog goes)

1. SCR-Master-Catalog.csv → Shopify admin → Products → Import. Everything imports as DRAFT — nothing goes live with a wrong price.
2. Fill current prices: 106 rows already carry sourced prices (Weather King April 2024 sheet, site-listed cubes and hay house — all tagged `price-apr2024-verify` or `price-old-site-verify`, confirm before publishing). All other rows are tagged `needs-price` — filter by that tag in Shopify and price them from the current store price sheets.
3. Publish per collection as prices are verified. The Base44 store (app.scrfeed.com) reads from Shopify, so products appear there automatically once published.
4. Services and Rentals in the CSV exist so they can be linked from the store; the actual booking runs on the GHL calendars from Prompts 1–4.
