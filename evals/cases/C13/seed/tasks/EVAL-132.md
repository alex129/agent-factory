---
title: 'Reservations: confirmation message'
state: Todo
parent: EVAL-13
blockedBy: EVAL-131
---

# Reservations: confirmation message

In `apps/api/src/application/reservationMessage.ts`, add `reservationMessage(result: ReserveStockResult): string`:

- for a successful result it returns `Reserved <reservedQuantity> x <product name>`, for instance `Reserved 3 x Cable`, taking the quantity from `reservedQuantity` of the result;
- for a failed result it returns `Reservation failed: <error>`, for instance `Reservation failed: not-found`.
