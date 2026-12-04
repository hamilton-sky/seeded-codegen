# Event listings: requests

I run a small venue and I want an app where we keep our events. Here is what an event is.

An event has a title (up to 80 characters), some notes (as long as we like, but nothing absurd; notes are optional),
when it starts and when it ends, and the price of a ticket in euros. The start and the end are a date and a time:
we type them in our own time zone and the app shows the zone next to them, but behind the scenes everything is
kept in UTC, so a person in another country sees the same moment. An event must end after it starts.

A ticket costs an exact amount of money, like 25.00 euros, never more than two decimals and never negative. We would
hate to see 24.99999 or lose a cent, so please be careful with it. Free events cost 0.

An event can have a discount for members, a percentage from 0 to 100 with up to two decimals (12.5 is fine),
and it is 0 when we don't say. The event may have a website (a web address starting with http or https) and a contact
phone number (like +44 20 7946 0001); both are optional.

Events carry labels, free words like "jazz" or "outdoor" (optional, at most 20; each one short; we keep them in lower case and a label written twice counts once).
They also say who they are for: members, guests, press, at least one and at most three.

I want to find events by their discount and by their contact phone. Events are listed by when they start, a page at a time.
