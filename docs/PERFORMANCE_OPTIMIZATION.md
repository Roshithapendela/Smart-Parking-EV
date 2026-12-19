# ParkVolt performance optimization

## Scope and audit

The baseline was rerun on main at 1dd5a53 with memory instrumentation added to the benchmark. Two unrelated untracked C++ exercises were excluded. The original Milestone 8 raw.csv and results.json remain historical data. The measurements below compare fresh runs on the same Windows machine. They describe specific workloads, not anticipated HTTP response times.

Before editing the algorithms, inspection showed that each service mutation checked both entire indexes, copied the record map and staged both indexes. The staged commit encoded keys for unchanged records as well. Each successful journal append caused a state request, full JSON serialization and replacement of five tables. Recovery requested one response per event sequentially. The baseline measured these paths as a whole and measured the SQL refresh separately. It did not isolate the exact contribution of each allocator, copy or tree instruction.

## Write path

The B-Tree uses minimum degree 3 and the B+ Tree uses order 4. No node capacity or split algorithm changed. The existing separator logic already updates affected nodes and ancestors. Rebuilding whole structures dominated individual index updates, so the optimization focused on the service boundary.

1. The coordinator mutex and service recursive mutex preserve the existing lock order. Validation and business checks run before index mutation.
2. Creation inserts the unique ID and composite key. Deletion removes both after booking and charger checks. Editing preserves the B-Tree. Only changes to availability, floor or hourly rate replace a B+ key. Non-indexed edits swap in a prepared record.
3. The service checks affected keys. Until the index work succeeds, the old record map remains the recovery source. On a recoverable index error, both indexes rebuild from the map and the exception propagates. A failed rebuild or allocation failure during tree mutation terminates the worker because partially split raw-pointer structures may be unsafe. The backend invalidates that worker, rolls back and replays committed events. Embedded C++ callers share this fail-stop policy.
4. A range scan resolves returned IDs directly against the locked record map. Full consistency checks remain available for diagnostics and tests.

With bounded keys and fixed node capacities, ID search is O(log n) plus expected constant record access. B+ range work is O(log n + k) for k candidates before residual filters. Listing is O(n) expected. Unordered storage may rehash. Ordinary insert, removal and indexed replacement involve logarithmic tree paths, with up to O(log² n) separator work during cascading changes. Non-indexed edits still pay for ID validation and lookup. Deletion scans booking history and the application checks chargers. Maintenance and availability may inspect bookings or sessions. Allocation can scan chargers, reservations and waiting requests. These costs depend on the other collections and are outside the slot-only fixture.

## Persistence and recovery

The Node transaction queue serializes local commands. PostgreSQL uses the existing transaction-level advisory lock, ordered event IDs and one checked-out client. The v2 worker emits affected sessions for live allocations, releases and dispatches. A single allocation can start multiple older compatible requests. The projection writer uses bound values to upsert the affected rows, refresh effective availability for chargers sharing each slot and compact surviving queue positions in ascending order. Queue compaction can require O(q) statements. Deletion and insertion preserve foreign keys. No new schema or journal data migration is required.

Journal insertion and reporting changes commit together. If a write fails or the worker changes during synchronization, speculative state is discarded. A lost COMMIT response remains ambiguous to the caller. Retrieve the record before retrying. The first request after worker restart with history replays the journal and performs a full snapshot refresh under the same lock. The migration command can also trigger this repair with a fresh worker. Repeated rejected commands can still force expensive recovery.

Replay retrieves pages of 128 events and sends each page through one pipe write. A page advances the cursor only after all responses succeed. Commands remain ordered and any rejected page discards the worker. Recovery is still linear in event count plus command execution and snapshot refresh. The full history remains authoritative.

### Checkpoint decision

Checkpoint restoration is deferred. The current worker emits reporting fields and has no validated import for historical sessions, cancelled bookings and ordered queue state. Replaying create commands from those fields could dispatch waiting requests or assign different chargers. A future checkpoint needs an authoritative versioned export, a consistent committed event ID, checksum and transactional publication under the same lock. Load into a fresh worker, rebuild and validate indexes and references, then replay later events. Missing, incompatible, incomplete or invalid checkpoints must fall back to the intact journal. This milestone uses journal recovery exclusively.

## How to repeat

Use an isolated checkout and Node 22 with backend dependencies installed. The before checkout needs the original 1dd5a53 service and worker, the new storage profiler and the same Windows memory counters in benchmark.cpp. Retain the original fixture call to service.commit(move(rows)) for that checkout. The optimized fixture fills the same map and calls rebuild_indexes once outside the timers. Run the commands below from dsa-engine, substituting before for after on the baseline. Copy the before files to the optimized benchmarks directory before running compare.mjs. The phase label selects the projection path in the profiler. It does not switch the compiled service or replay implementation.

~~~powershell
New-Item -ItemType Directory -Force build | Out-Null
node ../backend/scripts/build-worker.js
g++ -std=c++17 -O3 -DNDEBUG -pthread -Iinclude benchmarks/benchmark.cpp src/BTree.cpp src/BPlusTree.cpp src/ParkingService.cpp -lpsapi -o build/parkvolt_benchmark.exe
& ./build/parkvolt_benchmark.exe benchmarks/after.csv
node ../backend/scripts/profile-storage.js after
node benchmarks/compare.mjs
~~~

Use the same host for reporting. The comparison generator expects Windows working-set counters. The optional CMake target links psapi on Windows. CMake and CTest were unavailable here. Direct g++ test compilation enabled assertions explicitly with -UNDEBUG, including the randomized reference model and injected failed key replacement. CMake test targets also undefine NDEBUG.

Hardware and run settings

- **cpu** Intel(R) Core(TM) Ultra 7 155U
- **os** Windows_NT 10.0.26300 x64
- **compiler** g++ (Rev5, Built by MSYS2 project) 16.1.0
- **flags** -std=c++17 -O3 -DNDEBUG -pthread -lpsapi
- **memory** Windows whole-process working set and cumulative peak. Node RSS includes PGlite. Per-index memory unavailable.

The original [benchmark workload](BENCHMARKS.md) uses MT19937 seeded with 81073 + n for slots and 19273 + trial for probes. One discarded warmup precedes five measured trials. Point figures are batch averages for 512 probes, alternating hits and misses. Each availability filter returns available floor 3 records. Tree-only range batches select 12 windows per selectivity. Service writes are single timed calls on one preloaded service, using n and then n+1 records. The baseline is freshly measured and differs from the earlier published values.

Storage uses the -O2 worker and Node performance.now with a disposable in-memory PGlite instance, one warmup and three measured trials. Sync measures a transaction editing one slot with n projected slots, including JSON serialization. The previous full refresh is compared to the production incremental SQL writer supplied with the changed row in memory. This excludes worker transport, API authentication, journal insertion, disk durability and network latency. The separate replay fixture measures a cold worker read after one slot creation and n-1 empty queue dispatches. That isolates command traffic with a small final state. It does not measure reconstruction of n distinct slots. End-to-end HTTP behavior was tested functionally.

Windows working set is sampled after the service workload while reference vectors and benchmark indexes coexist. Peak is cumulative for the process, including preceding sizes. Node RSS is sampled after checking the storage fixture and includes PGlite and JavaScript allocations. Node RSS excludes the child worker. Separate worker RSS, individual allocation counts, node/string footprints, database-server memory and transient snapshot peaks were unavailable. Fewer temporary trees and copied strings are expected from the code path. No bytes are attributed to individual structures.

## Measurements

Values are medians with slowest trial in parentheses. Five or three observations do not support a stable p95. Reduction = 100 × (before − after) / before. Ratio = before / after. A ratio below one indicates regression. Negative results are retained. Full matrix and input files are in [benchmarks](../dsa-engine/benchmarks/).

### 1,000 slots or replay events

| Operation | Unit | Before (max) | After (max) | Reduction | Ratio |
|---|---|---:|---:|---:|---:|
| B-Tree Build | ms | 0.317 (0.351) | 1.020 (1.238) | -221.7734% | 0.31× |
| B+ Tree Build | ms | 0.467 (0.533) | 1.666 (2.005) | -256.6688% | 0.28× |
| B-Tree Mixed | µs | 0.125 (0.131) | 0.387 (0.452) | -208.7363% | 0.32× |
| B+ Tree Mixed | µs | 0.132 (0.141) | 0.417 (0.535) | -215.3619% | 0.32× |
| ParkingService Mixed | µs | 0.193 (0.287) | 0.617 (0.865) | -219.8582% | 0.31× |
| B+ Tree Medium | µs | 1.250 (1.608) | 3.642 (9.433) | -191.3333% | 0.34× |
| B-Tree Insert | µs | 0.412 (0.483) | 1.364 (2.458) | -230.6818% | 0.30× |
| B+ Tree Insert | µs | 0.564 (0.606) | 2.659 (3.186) | -371.4681% | 0.21× |
| B-Tree Delete | µs | 0.291 (0.325) | 0.748 (1.277) | -157.5269% | 0.39× |
| B+ Tree Delete | µs | 0.481 (0.541) | 1.517 (4.009) | -215.2597% | 0.32× |
| ParkingService Filter | ms | 0.052 (0.057) | 0.050 (0.054) | 3.4749% | 1.04× |
| ParkingService Add | µs | 2,710.700 (3,621.700) | 13.200 (14.200) | 99.5130% | 205.36× |
| ParkingService Availability | µs | 2,779.200 (3,628.900) | 25.800 (27.700) | 99.0717% | 107.72× |
| ParkingService Edit | µs | 2,776.900 (3,365.800) | 16.300 (23.000) | 99.4130% | 170.36× |
| ParkingService Remove | µs | 2,893.800 (4,523.100) | 8.100 (10.300) | 99.7201% | 357.26× |
| Storage sync | ms | 60.912 (63.886) | 6.004 (6.989) | 90.1435% | 10.15× |
| Storage replay | ms | 100.017 (110.333) | 82.244 (103.593) | 17.7701% | 1.22× |
| Storage rss | MiB | 329.527 (506.004) | 334.422 (506.066) | -1.4853% | 0.99× |
| Process Working set | MiB | 7.930 (7.996) | 7.633 (7.652) | 3.7438% | 1.04× |
| Process Peak working set | MiB | 7.996 (7.996) | 7.652 (7.652) | 4.2990% | 1.04× |

### 10,000 slots or replay events

| Operation | Unit | Before (max) | After (max) | Reduction | Ratio |
|---|---|---:|---:|---:|---:|
| B-Tree Build | ms | 4.329 (5.407) | 14.218 (15.637) | -228.4256% | 0.30× |
| B+ Tree Build | ms | 5.941 (9.373) | 20.263 (29.027) | -241.0810% | 0.29× |
| B-Tree Mixed | µs | 0.479 (0.530) | 1.322 (1.742) | -176.0604% | 0.36× |
| B+ Tree Mixed | µs | 0.747 (1.250) | 1.748 (2.729) | -133.9780% | 0.43× |
| ParkingService Mixed | µs | 0.925 (1.650) | 2.083 (2.840) | -125.2165% | 0.44× |
| B+ Tree Medium | µs | 15.000 (17.692) | 33.317 (47.317) | -122.1111% | 0.45× |
| B-Tree Insert | µs | 1.598 (1.786) | 3.591 (4.378) | -124.6334% | 0.45× |
| B+ Tree Insert | µs | 2.217 (9.600) | 3.952 (10.628) | -78.2241% | 0.56× |
| B-Tree Delete | µs | 0.588 (1.509) | 2.527 (3.711) | -330.0532% | 0.23× |
| B+ Tree Delete | µs | 1.809 (3.025) | 5.073 (9.064) | -180.3972% | 0.36× |
| ParkingService Filter | ms | 1.076 (1.109) | 0.561 (0.972) | 47.8911% | 1.92× |
| ParkingService Add | µs | 41,552.300 (44,594.200) | 29.500 (50.400) | 99.9290% | 1,408.55× |
| ParkingService Availability | µs | 40,448.300 (42,137.100) | 57.600 (65.900) | 99.8576% | 702.23× |
| ParkingService Edit | µs | 39,693.200 (55,971.800) | 37.500 (42.200) | 99.9055% | 1,058.49× |
| ParkingService Remove | µs | 39,689.600 (60,285.100) | 23.200 (32.400) | 99.9415% | 1,710.76× |
| Storage sync | ms | 415.751 (472.512) | 3.154 (3.793) | 99.2413% | 131.81× |
| Storage replay | ms | 549.066 (606.161) | 386.003 (411.302) | 29.6982% | 1.42× |
| Storage rss | MiB | 554.305 (684.887) | 543.316 (545.262) | 1.9824% | 1.02× |
| Process Working set | MiB | 25.535 (26.488) | 21.473 (21.574) | 15.9094% | 1.19× |
| Process Peak working set | MiB | 27.195 (27.195) | 22.664 (22.910) | 16.6619% | 1.20× |

### 50,000 slots or replay events

| Operation | Unit | Before (max) | After (max) | Reduction | Ratio |
|---|---|---:|---:|---:|---:|
| B-Tree Build | ms | 29.031 (34.318) | 64.245 (109.209) | -121.3005% | 0.45× |
| B+ Tree Build | ms | 39.946 (73.969) | 105.184 (194.685) | -163.3171% | 0.38× |
| B-Tree Mixed | µs | 1.007 (1.103) | 1.845 (2.271) | -83.1491% | 0.55× |
| B+ Tree Mixed | µs | 1.476 (1.816) | 2.391 (2.747) | -61.9905% | 0.62× |
| ParkingService Mixed | µs | 1.477 (1.624) | 2.496 (2.691) | -68.9938% | 0.59× |
| B+ Tree Medium | µs | 72.950 (80.117) | 114.517 (147.500) | -56.9797% | 0.64× |
| B-Tree Insert | µs | 2.539 (2.991) | 4.575 (6.172) | -80.1846% | 0.55× |
| B+ Tree Insert | µs | 3.464 (4.680) | 5.956 (7.480) | -71.9441% | 0.58× |
| B-Tree Delete | µs | 1.497 (2.141) | 4.206 (5.031) | -181.0021% | 0.36× |
| B+ Tree Delete | µs | 5.006 (5.548) | 10.869 (19.194) | -117.1036% | 0.46× |
| ParkingService Filter | ms | 7.305 (8.402) | 1.763 (2.798) | 75.8624% | 4.14× |
| ParkingService Add | µs | 361,085.200 (413,903.500) | 35.600 (54.300) | 99.9901% | 10,142.84× |
| ParkingService Availability | µs | 325,142.400 (389,765.300) | 59.900 (110.800) | 99.9816% | 5,428.09× |
| ParkingService Edit | µs | 315,260.800 (425,522.500) | 50.200 (61.500) | 99.9841% | 6,280.10× |
| ParkingService Remove | µs | 315,716.100 (377,231.200) | 30.600 (41.000) | 99.9903% | 10,317.52× |
| Storage sync | ms | 2,062.399 (3,257.102) | 4.292 (4.858) | 99.7919% | 480.47× |
| Storage replay | ms | 2,823.999 (2,901.431) | 1,323.802 (2,044.876) | 53.1231% | 2.13× |
| Storage rss | MiB | 530.402 (541.480) | 498.836 (499.996) | 5.9514% | 1.06× |
| Process Working set | MiB | 104.055 (104.320) | 81.859 (82.906) | 21.3304% | 1.27× |
| Process Peak working set | MiB | 107.879 (107.879) | 85.789 (87.094) | 20.4765% | 1.26× |

### 100,000 slots or replay events

| Operation | Unit | Before (max) | After (max) | Reduction | Ratio |
|---|---|---:|---:|---:|---:|
| B-Tree Build | ms | 72.453 (75.125) | 154.940 (213.737) | -113.8472% | 0.47× |
| B+ Tree Build | ms | 118.416 (131.513) | 235.926 (328.587) | -99.2338% | 0.50× |
| B-Tree Mixed | µs | 1.283 (1.336) | 2.518 (3.003) | -96.2253% | 0.51× |
| B+ Tree Mixed | µs | 1.783 (1.808) | 2.954 (3.600) | -65.7209% | 0.60× |
| ParkingService Mixed | µs | 1.796 (1.851) | 2.889 (3.563) | -60.8483% | 0.62× |
| B+ Tree Medium | µs | 152.675 (249.192) | 232.600 (388.433) | -52.3498% | 0.66× |
| B-Tree Insert | µs | 2.936 (3.595) | 5.205 (84.272) | -77.2751% | 0.56× |
| B+ Tree Insert | µs | 4.109 (6.280) | 5.025 (5.544) | -22.2814% | 0.82× |
| B-Tree Delete | µs | 2.566 (2.652) | 4.983 (12.916) | -94.2144% | 0.51× |
| B+ Tree Delete | µs | 6.670 (7.972) | 12.775 (16.819) | -91.5203% | 0.52× |
| ParkingService Filter | ms | 14.828 (18.777) | 3.865 (4.497) | 73.9332% | 3.84× |
| ParkingService Add | µs | 832,813.100 (985,205.900) | 47.100 (52.900) | 99.9943% | 17,681.81× |
| ParkingService Availability | µs | 810,152.300 (843,398.100) | 63.700 (77.600) | 99.9921% | 12,718.25× |
| ParkingService Edit | µs | 774,980.200 (822,313.500) | 54.000 (57.700) | 99.9930% | 14,351.49× |
| ParkingService Remove | µs | 762,658.100 (826,513.000) | 41.700 (50.700) | 99.9945% | 18,289.16× |
| Storage sync | ms | 4,688.514 (4,833.324) | 2.556 (3.436) | 99.9455% | 1,834.17× |
| Storage replay | ms | 4,409.216 (4,746.952) | 1,820.483 (2,668.600) | 58.7119% | 2.42× |
| Storage rss | MiB | 721.812 (726.316) | 666.113 (670.273) | 7.7166% | 1.08× |
| Process Working set | MiB | 198.883 (199.879) | 157.094 (157.289) | 21.0119% | 1.27× |
| Process Peak working set | MiB | 206.863 (207.371) | 167.641 (167.641) | 18.9607% | 1.23× |

## Interpretation and verification

All four service writes exceeded the 90% reduction target at 100,000 slots. The gain measures avoiding a whole staged rebuild in this synthetic workload. It cannot be applied directly to request throughput. Filtering improved after removing redundant per-candidate tree searches. Mixed ID lookup and several tree-only operations were slower in the second run. Unchanged binary and linear controls also slowed. The two runs were sequential, without CPU affinity, frequency or background-load control. Small read differences cannot be confidently attributed to the code changes.

All six native executables, nine backend tests, standalone local PostgreSQL creation/recovery/failure checks, the frontend build and the Edge workflow passed. The workflow exercised the selector and two screen widths. The authenticated read-only API validates comparison.json. The browser performs no benchmark execution.

[Desktop](../frontend/screenshots/optimization-1440.png) · [Mobile](../frontend/screenshots/optimization-360.png)
