# ParkVolt index and service benchmarks

## Version history

This page records the historical Milestone 8 run at commit 1dd5a53. Its CSV and JSON are preserved. The current dashboard uses comparison.json. See [Milestone 9](PERFORMANCE_OPTIMIZATION.md) for the new workloads and results. Use a separate checkout of 1dd5a53 to reproduce the original run without replacing artifacts.

## Reproduce the published run

From the repository root in PowerShell, with g++ and Node on PATH, run the following commands. Keep the compiler and reporting machine the same. The report generator reads compiler and hardware metadata on the reporting machine. Stop on any nonzero exit code.

~~~powershell
Set-Location dsa-engine
New-Item -ItemType Directory -Force build | Out-Null
g++ -std=c++17 -O3 -DNDEBUG -pthread -Iinclude benchmarks/benchmark.cpp src/BTree.cpp src/BPlusTree.cpp src/ParkingService.cpp -o build/parkvolt_benchmark.exe
if ($LASTEXITCODE) { throw "Compilation failed" }
& ./build/parkvolt_benchmark.exe benchmarks/raw.csv
if ($LASTEXITCODE) { throw "Measurement failed" }
Set-Location ..
node dsa-engine/benchmarks/report.mjs
~~~

The optional CMake target is excluded from the default build and CTest. For a single-configuration GNU build, from the repository root use the following commands. Match compiler flags to the recorded configuration before publishing another report.

~~~sh
cmake -S dsa-engine -B dsa-engine/build/release -DCMAKE_BUILD_TYPE=Release
cmake --build dsa-engine/build/release --target parkvolt_benchmark
dsa-engine/build/release/parkvolt_benchmark dsa-engine/benchmarks/raw.csv
node dsa-engine/benchmarks/report.mjs
~~~

Use the [raw elapsed nanoseconds](../dsa-engine/benchmarks/raw.csv) to audit the [JSON medians](../dsa-engine/benchmarks/results.json). The original API read that fixed JSON file, checks the complete matrix and requires an administrator session. In ParkVolt open Engine performance. An absent file yields an empty state and a malformed file yields an error. Running the server or opening the page never launches the executable.

## Workload

The release run used Windows NT 10.0.26300 x64, Intel Core Ultra 7 155U, 14 logical processors reported by Node, and MSYS2 g++ 16.1.0. The benchmark uses the revised custom indexes. At reference f111a84 the B+ implementation recursively rebuilt all separators after each mutation. The measured version updates split nodes, affected siblings and remaining deletion ancestors. No baseline timing for the prior code was collected.

* For each n, seed mt19937 with 81073 + n. IDs use PV- and the decimal value 1000000 + 2i. The generator draws roughly 65% available and 25% EV-capable, floors 0 through 9 and hourly rates 100 through 500 cents in steps of 25. Shuffle once per fixture with the same seed sequence. Standard-library shuffle details can vary by toolchain.
* Each size gets a discarded warmup and five fresh fixtures. Trial j uses probe seed 19273 + j. All point indexes use identical shuffled IDs, including a dedicated B+ ID tree storing the same ID as its value. Production B+ keys use the service encoder, with availability, zero-padded ten-digit floor and cents, then ID separated by vertical bars. B-Tree minimum degree is 3 and B+ order is 4.
* Point batches contain 512 probes per method and workload. Misses use interleaved odd identifiers. Mixed probes alternate hits and misses. Range batches materialize 12 inclusive windows selected by rank over the full composite order. Windows cover exactly 0.1%, 1% or 10% of n. Each baseline emits the same IDs, with order normalized outside the timer.
* Build measures a fresh copy for each ID vector, with a separate sorted-vector sort. Composite construction includes ordering. Updates insert 64 unique odd IDs into each index then erase those exact IDs. Linear vector insertion appends and may reallocate. Erasing those recently appended IDs involves a long search and a short shift. Sorted insertion and removal use lower_bound. The test excludes duplicate checking for vector appends.
* An untimed friend fixture calls the real ParkingService commit method once to avoid n staged rebuilds during setup. Timed service reads use the mixed probes and one availability query on floor 3. Writes add a slot, mark it occupied, edit its rate and remove it, so later writes operate on n+1 records. The service checks consistency and stages both indexes. No HTTP, serialization, PostgreSQL transaction, snapshot refresh, journal replay or network time is included.
* steady_clock measures each batch. Raw elapsed nanoseconds divided by batch size give one estimate per trial. The reported median is the middle of five estimates. It is a median of batch averages. Output checks compare point flags, range contents, full index contents and service state. Checks and printing are outside timed regions and remain enabled under NDEBUG.
* The fixed test order, allocator reuse, other resident fixtures, hardware load and cache locality affect results. These are single-process, single-machine observations. Individual data-structure allocations, process resident memory and peak resident memory were unavailable. A process high-water mark would include multiple indexes, reference vectors, results and runtime overhead.

## Measured medians

Mixed ID search in microseconds per lookup and service edits in milliseconds.

| Slots | Linear | Binary | B-Tree | B+ ID | Service lookup | Edit (ms) |
|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 2.355 | 0.099 | 0.132 | 0.145 | 0.218 | 3.498 |
| 10,000 | 29.241 | 0.302 | 0.633 | 0.874 | 1.062 | 56.614 |
| 50,000 | 133.900 | 0.423 | 1.036 | 1.470 | 1.539 | 490.172 |
| 100,000 | 555.552 | 0.821 | 1.971 | 2.708 | 3.110 | 1872.405 |

At 100,000 slots, all columns below use microseconds per query.

| Query | Linear | Sorted | B-Tree | B+ |
|---|---:|---:|---:|---:|
| Hit | 374.925 | 0.995 | 2.040 | 2.624 |
| Miss | 738.252 | 0.966 | 2.263 | 2.726 |
| 100 matches | 3693.675 | 17.017 | — | 44.017 |
| 1,000 matches | 3700.042 | 89.475 | — | 276.217 |
| 10,000 matches | 4290.758 | 911.092 | — | 2409.742 |

| ID index at 100,000 | Build (ms) | Insert (µs) | Delete (µs) |
|---|---:|---:|---:|
| Linear | 1.463 | 38.378 | 737.930 |
| Sorted | 1.385 copy + 39.216 sort | 533.311 | 469.578 |
| B-Tree | 177.755 | 4.761 | 4.513 |
| B+ ID | 364.358 | 6.192 | 13.808 |

Composite construction took 103.849 ms for the sorted pairs and 559.960 ms for the B+ Tree. At 100,000 slots the service filter took 30.010 ms. Add, availability change, edit and remove took 1.948, 1.831, 1.872 and 1.807 seconds respectively. These include the entire service write path. This experiment does not isolate the rebuild portion.

## Interpretation

Under fixed node capacity and bounded key length, balanced B-Tree and B+ Tree point search, insertion and deletion have textbook O(log n) cost. A B+ range scan is O(log n + k) for k returned keys. This implementation descends to a first leaf when refreshing internal separators, so cascading updates can take O(log² n). Repeated insertion builds are more expensive than copying a vector. Service writes copy the record map, check consistency and rebuild both trees by repeated insertion. They exceed a single logarithmic update. Service filtering also verifies individual candidate IDs.

Linear search is O(n), append amortized O(1), and ordered vector search O(log n) after an O(n log n) sort. Contiguous storage can improve cache locality. Tree node pointers, string values and partial occupancy add memory overhead. Sorted vector inserts and erases can shift O(n) elements. Here the sorted vector led point and range reads while both trees had lower ordered update costs. The charts use log time scales, and each bar is accompanied by its numeric value.
