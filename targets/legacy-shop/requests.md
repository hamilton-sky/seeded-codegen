# A shop whose database already exists: requests

The shop's database was made years ago and its names are not ours. Customers live in the table `tbl_customers`, numbered
1, 2, 3 in a column called `customer_id`, and their email is in a column called `EMAIL_ADDR`. Orders are in a table
called `Orders` (capital O), each with a long random identifier in `order_uuid`, the customer's number in `cust_id` and
the order's title in a column called `ttl`. Products are in `products`, and a product is known by its SKU, a text code in
a column called `sku`. The new app must read and write those tables and columns as they are, not make new ones.

Through the app people still see plain names: a customer has an `id`, an `email`, a `name` and an optional `age` (18 to
120); an order has a `customerId`, a `status` (open or paid), a `postTitle`, a `qty` of at least 1, a `price` and a `total`
(quantity times price, worked out by the database); a product has a `title`. Every id travels as text, the customers'
numbers too: customer 7 is "7". An id that cannot exist, such as "nope" for a customer or for an order, is a plain not found.

Orders are found by status and by customer, and a customer's orders are at GET /customers/:id/orders. A customer who has
orders cannot be deleted. An order can be put under products.
