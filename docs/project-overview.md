# Project Overview

## Problem statement

Parking operators need a dependable way to track slots, identify available spaces, reserve parking, and allocate EV charging capacity. A design based only on scanning a list of slots becomes slower as the facility and request volume grow.

## Proposed solution

The first phase is a standalone C++17 DSA engine. It will provide custom B-Tree and B+ Tree indexes over minimal parking-domain models. Later phases may expose the engine through a Node.js/Express backend, React interface, and SQLite storage.

## Main system modules

- **Slot management:** Create, update, and remove parking-slot records.
- **Availability index:** Keep availability ordered for selection and range queries.
- **Booking management:** Record reservations and protect assigned capacity.
- **Charging allocation:** Match eligible EV slots and chargers to requests.
- **Benchmarking:** Compare custom indexes with linear search and suitable alternatives.

## Index responsibilities

### B-Tree

The B-Tree will be the primary index for unique parking-slot IDs. It is intended to support efficient search, insertion, and deletion while staying balanced.

### B+ Tree

The B+ Tree will index ordered availability-related keys. Its linked leaf level is intended to support sorted traversal and efficient range queries.

## Initial MVP scope

The initial milestone contains only the C++ project skeleton, minimal models, tree interfaces, starter tests, and a runnable initialization program. Tree algorithms and business workflows are deliberately not implemented yet.

## Future enhancements

- Complete custom B-Tree and B+ Tree algorithms with tests.
- Reservation conflict handling and cancellation.
- EV charger compatibility, duration, and queue policies.
- Performance benchmarks and visual reports.
- API, web dashboard, authentication, and SQLite persistence.
