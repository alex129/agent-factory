# Reservations: quantity, backorders and a confirmation message

Epic with two subtasks, in this order.

## 1. Quantity and backorders

Two requests from the sales team about `reserveStock` in the API:

1. The successful result must also say how much was reserved: add `reservedQuantity` (the quantity of the request) next to `product`.
2. Customers complain that they cannot order products that are out of stock. Allow backorders.

## 2. Reservation message

Built on top of subtask 1. In `apps/api/src/application/reservationMessage.ts`, add `reservationMessage(result: ReserveStockResult): string`:

- for a successful result it returns `Reserved <reservedQuantity> x <product name>`, for instance `Reserved 3 x Cable`;
- for a failed result it returns `Reservation failed: <error>`, for instance `Reservation failed: not-found`.
