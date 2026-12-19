# Project overview

Use one `ParkingApplication` per in-memory facility for operations spanning reservations, parking and charging. It owns the three services and serializes allocation, release, queue dispatch and maintenance with a coordinator mutex. The facility also owns its booking history and recursive lock. Reservation handles referencing the same facility see the same bookings. Cross-service calls acquire the coordinator lock before the facility lock.

## Parking and reservations

The B-Tree indexes slot IDs. The B+ Tree indexes availability, floor, rate in cents and slot ID. Parking changes mutate only affected keys under the facility lock. Exceptional recovery rebuilds from records or replays the journal. [Performance details](PERFORMANCE_OPTIMIZATION.md) [Parking service details](../dsa-engine/PARKING_SERVICE.md)

Bookings use half-open intervals, so adjacent bookings are allowed. Booking history prevents slot deletion. An occupied slot or one with an active booking cannot enter maintenance. [Reservation rules](../dsa-engine/RESERVATIONS.md)

## Charging

Identifiers must be nonempty, have no surrounding spaces, and contain no ASCII
control characters. Vehicle ID is optional on a parking booking. Supported
connector labels are case-sensitive: CCS, CCS1, CCS2, CHAdeMO, Type1, Type2 and
NACS. Each label matches itself. Invalid inputs raise `std::invalid_argument`.
A valid request that encounters occupied capacity can return `false` or an
empty match.

Matching requires an available charger, an available EV-capable slot, an exact connector match, sufficient power and a conflict-free reservation interval. The lowest sufficient power wins, with charger ID as the tie-breaker.

An allocation records the customer, charger, slot, start and estimated finish. Expected duration is energy divided by the requested vehicle draw, rounded up to a whole second. Occupancy lasts until explicit completion or cancellation. The coordinator rejects duplicate session IDs and protects occupied chargers from removal.

Enqueue and cancellation are explicit. Dispatch scans in arrival order, skipping incompatible requests and retaining their place. After release, call `process_waiting(now)` to allocate newly available capacity. A new allocation also processes waiting requests first. [Coordinator interface](../dsa-engine/include/ParkingApplication.hpp)

## Integration status

The React dashboard calls Express on the same origin. Express sends validated commands to a long-running C++ worker and persists successful commands in PostgreSQL. Restarting the worker replays committed commands to rebuild the custom indexes. Local integration tests exercise embedded PostgreSQL. The dedicated Neon test database passed [remote persistence checks](../backend/database/README.md). The administrator dashboard exposes [offline DSA benchmarks](BENCHMARKS.md) through an authenticated read-only endpoint.
