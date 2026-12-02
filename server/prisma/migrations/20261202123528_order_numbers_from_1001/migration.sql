-- Customer-facing order numbers start at 1001 (design shows №1048), so early orders don't look like test data.
ALTER SEQUENCE "Order_number_seq" RESTART WITH 1001;
