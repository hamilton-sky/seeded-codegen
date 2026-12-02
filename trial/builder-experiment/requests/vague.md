# Equipment rental shop: requests

I run a small equipment rental shop (power tools, ladders, generators, party gear) and want a back-office app.

Customers rent items for a period. A rental starts as a quote, the customer confirms it, staff hand the items over,
and later the items come back. If items come back late we charge a late fee, and if something comes back broken we
record the damage and charge for it. A rental can be cancelled before handover but not after. You can't hand over a
rental that has no items on it, and you can't add or remove items once it has been handed over.

Every item has a daily price and a deposit. A rental's total should come out of its lines, and each line's cost is
the daily price times the number of days. Some items need servicing after a set number of rentals; once an item is
due for service it can't be rented until a technician marks the service done.

Staff are counter clerks, technicians and managers. Clerks handle customers and rentals, technicians handle servicing
and damage reports, and only managers can change prices, delete things or waive a late fee. Customers themselves
don't log in.

Every night, rentals that are past their return date and not back should be flagged overdue. Send our accounting
system a notification when a rental is returned or when damage is recorded.
