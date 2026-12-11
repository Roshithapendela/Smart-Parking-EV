# Parking service

`ParkingService` stores complete slot records in memory and uses the custom
B-Tree for ID lookup. Its B+ Tree keys encode availability, floor, hourly rate
in cents, and slot ID, in that order. Floor and rate are zero-padded so string
order matches numeric order. Availability queries scan the matching status
range; when both status and floor are supplied, the scan is narrowed to that
floor. Remaining floor and rate filters are applied to the resulting records.

The service validates nonempty IDs and nonnegative floors and rates, rejects
duplicate IDs, and reports invalid filter ranges with `std::invalid_argument`.
Its `indexes_consistent` method compares records with both indexes.

Each change stages replacement indexes from the current records, applies tree
insertions and deletions to those indexes, and commits them with the new records.
This avoids exposing a partially updated service if staging fails, but rebuilding
the indexes costs O(n) or more per change. It is a correctness-first prototype,
not a scalable incremental update strategy. Slot and booking operations share a facility mutex. Data is held in memory. Use `ParkingApplication::set_maintenance` to take a
free slot out of service. Any active booking, including a future booking,
blocks the transition until cancellation or completion. Occupied slots also
block it. Ending maintenance restores availability. The application mutex
serializes these transitions with booking, charging and queue dispatch.
