# Registration and approval

How a shop or a rider joins KIOSK, and who decides. Registering is free. Sending the form approves nobody.

## What people fill in

The form is saved on the server page by page, so it can be finished later or on another phone. Leaving a page saves it.

| Page | Business                                                                  | Rider                                                             |
| ---- | ------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1    | Owner's name, ID number, M-Pesa number, email (optional), another contact | Legal name, ID number, email (optional)                           |
| 2    | Shop's name, what it sells, phone                                         | Home, and the estates to work in                                  |
| 3    | Estate, town, county, landmark, a pin on the map                          | Motorbike, bicycle, on foot, tuk-tuk, car or van; plate and model |
| 4    | Opening and closing time, how orders reach customers                      | M-Pesa number, emergency contact, next of kin                     |
| 5    | Till or Paybill, KRA PIN                                                  | Documents                                                         |
| 6    | Documents                                                                 | Check and send                                                    |
| 7    | Check and send                                                            |                                                                   |

| Documents | Who sends them                                                                              |
| --------- | ------------------------------------------------------------------------------------------- |
| Business  | The owner's ID, the shop front, and the business permit or the reason there is none         |
| Rider     | ID front and back, and a photo of themselves                                                |
| Motor     | Also a driving licence and insurance. A logbook is optional. Bicycles and walkers need none |

Files are JPG, PNG, WebP or PDF, up to 8 MB. They go to private storage. Only the person's own finished upload is
accepted.

## Where a registration can stand

| Status                          | Means                                              | Next                                                    |
| ------------------------------- | -------------------------------------------------- | ------------------------------------------------------- |
| Draft                           | Being filled in                                    | Submitted                                               |
| Submitted                       | Sent                                               | Pending review, at once, after the automatic comparison |
| Pending review                  | Waits for somebody. "Pending approval" in the apps | Under verification, additional information, rejected    |
| Under verification              | Somebody is checking it                            | Approved, additional information, rejected              |
| Additional information required | Back with the applicant, with a message            | Submitted                                               |
| Approved                        | They can trade or ride                             | Suspended, deactivated                                  |
| Rejected                        | Turned down, with the reason                       | Submitted again                                         |
| Suspended                       | On hold                                            | Approved, deactivated                                   |
| Deactivated                     | Closed. Only staff can open it again               | Approved                                                |

Every step is a row in `application_events`, with who did it, when and what the person was told. The database itself
refuses to change or delete these rows. What staff do is in the audit log as well.

## What keeps the others out

- Every business and rider request checks for an approved grant on the server. Until then nothing opens: no orders, no
  going online, no jobs.
- Approving needs `verify_businesses` or `verify_riders`. A refused try is recorded. Nobody can decide their own.
- Approving also needs a complete form, every document, and a tick for each check. The ticks are kept with the name.
- One registration for each person and app, on a phone number they proved with a code. An ID number can be used once for
  businesses and once for riders. The refusal doesn't say whose it is.
- Shared phones, tills, plates and contacts are shown to staff as something to ask about, with an innocent explanation.
  They block nobody.
- Staff see the last three digits of an ID number, and phone numbers with the middle hidden. Seeing more needs a reason.
  Each document opens for five minutes. Both are recorded.

## Changing details later

The owner or rider opens **Verified details** in the app. New details wait for a check, and the approved ones stay in use
until then. If new details are turned down, the account stays open. A shop's new payout number also needs somebody with the
power `tills`. Opening hours, delivery and the shop's phone number are changed on the shop's own pages, without a check.

## What people are told

A message is kept in the app under **Messages from KIOSK**, and goes out as a notification, or an SMS where no
notification can reach them, when a registration is received, being checked, needs something, is approved or rejected, and
when an account is suspended, opened again or closed. SMS needs the provider to be set up:
[ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md).

## What isn't there

- KIOSK compares nothing with the government's records. A person looks at the photos. An automatic check of IDs, KRA PINs
  or permits needs a contract with a provider.
- Without a Google Maps key, the map is drawn: the coast and the estates in their real places, without streets.
- None of this has been tried on real phones, or with real SMS and hosted storage.
