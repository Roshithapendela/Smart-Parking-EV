# ParkVolt performance and recovery

## Reproduction

From the repository root run `node backend/scripts/verify-local-pg.js --profile`. The launcher creates a random-password loopback PostgreSQL cluster. The workload refuses external endpoints. Use the same harness on the Milestone 15 server and the current server. Keep request logging off for this comparison.

The Node HTTP client runs in the Express process. It registers a synthetic user, adds 100 slots across five floors, restarts the worker and reads state, then measures 20 sequential reservation writes. After 20 warmup reads, eight clients each perform 50 authenticated floor-filtered availability requests per round. Each result must contain 20 slots. Three rounds run per variant. Memory includes the local client and API process, excluding PostgreSQL and the C++ process. Pool and memory samples are taken every 5 ms.

## Local results

| Metric | Milestone 15 | Milestone 16 |
| --- | ---: | ---: |
| Median latency per round, ms | 50.79 / 83.42 / 88.81 | 54.45 / 51.32 / 61.16 |
| p95 per round, ms | 84.80 / 99.72 / 105.80 | 79.72 / 63.22 / 104.14 |
| Requests per second | 154.42 / 94.25 / 88.84 | 135.09 / 154.90 / 123.35 |
| Errors | 0 of 1200 | 0 of 1200 |
| Peak Node RSS, MiB | 115.46 | 116.22 |
| Peak active connections out of five | 1 | 5 |
| Peak pool waiters | 0 | 3 |
| Restart, replay and state read, ms | 23.64 | 66.41 |
| Mean reservation write, ms | 3.24 | 11.19 |

Authenticated reads previously ran migration DDL checks and acquired a migration lock every time. The application now shares a successful migration check per PostgreSQL pool and retries failures. A separate intermediate run with only this change yielded 95.94 / 104.02 / 109.07 requests per second. A single parameterized session read now uses the pool independently of the serialized engine. Embedded access stays serialized. No authorization decisions are cached.

The median of the three round medians fell from 83.42 to 54.45 ms. Median round throughput rose from 94.25 to 135.09 requests per second. The pool reached capacity. The slower single restart sample and write timings warrant repeated profiling on an idle machine. These short runs varied substantially with machine load. They do not predict hosted capacity. No load ran against Neon.

## Indexes and recovery

Configure CMake and Ninja on PATH, then run from the root:

```sh
cmake -S dsa-engine -B dsa-engine/build/debug -G Ninja -DCMAKE_BUILD_TYPE=Debug -DCMAKE_CXX_COMPILER=g++
cmake --build dsa-engine/build/debug
ctest --test-dir dsa-engine/build/debug --output-on-failure
```

The model test rejects disabled assertions. It uses seed 16015 and 36,000 randomized steps over three configurations, comparing the custom B-Tree traversal and B+ Tree inclusive leaf scans with an ordered set. Complete drains exercise merges. Existing service tests cover indexed updates.

The command journal remains authoritative. Replay reads ordered batches of 128 and refreshes projections on cold recovery. A checkpoint built from reporting tables alone would risk losing queue order or lifecycle state. No truncation or checkpoint shortcut was introduced. A future checkpoint needs a versioned worker snapshot, committed journal position, replay parity checks and fallback to full recovery.

GET /api/health reports liveness and uptime. GET /api/ready checks a journal-backed worker read and returns 503 on failure. Requests share a probe and its result for 1.5 seconds. Probe traffic should remain sparse. The concurrency tests cover a single Node process and its worker. Cross-host saturation and external Stripe delivery remain unmeasured.
