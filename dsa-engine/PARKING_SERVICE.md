# Parking service

`ParkingService` stores complete slot records in memory and uses the custom
B-Tree for ID lookup. Its B+ Tree keys encode availability, floor, hourly rate
in cents, and slot ID, in that order. Floor and rate are zero-padded so string
order matches numeric order. Availability queries scan the matching status
range; floor and rate filters are applied to the resulting records.

The service validates nonempty IDs and nonnegative floors and rates, rejects
duplicate IDs, and reports invalid filter ranges with `std::invalid_argument`.
Its `indexes_consistent` method compares records with both indexes.

Each change stages replacement indexes from the current records, applies tree
insertions and deletions to those indexes, and commits them with the new records.
This avoids exposing a partially updated service if staging fails, but rebuilding
the indexes costs O(n) or more per change. It is a correctness-first prototype,
not a scalable incremental update strategy. The service is not thread-safe and its
data is not persisted. It represents availability as a boolean; maintenance
status and time-based reservations are not yet supported.
