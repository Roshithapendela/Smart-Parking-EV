# Smart Parking & EV Charging Allocation System

[ParkVolt Tech Park demo and testing guide](docs/DEMO.md) · Five floors, six scenarios and an isolated database seed.

The React dashboard manages parking, reservations and EV charging through Express and a persistent C++17 worker. PostgreSQL stores the command history used to restore the facility after a restart.

## Run the application

Install Node.js 22.12 or newer and a C++17 g++ compiler on PATH. From the repository root:

```powershell
cd frontend
npm ci
npm run build
cd ../backend
npm ci
npm run build:engine
npm start
```

Open http://127.0.0.1:3000 and select **Create account** for customer access. For infrastructure management, [initialize an administrator](backend/README.md#administrator-initialization) and sign in with that account. Add an EV-capable slot, add a charger for it in Charging, then start a session. The dashboard shows its estimated finish time and releases the slot when you finish the session. Local storage works on first run. To use Neon, set DATABASE_URL in the server environment before startup. [Storage details](backend/database/README.md)

## Project layout

- [dsa-engine](dsa-engine/) contains the custom trees, domain services, coordinator, demo and six C++ test programs.
- [backend](backend/README.md) contains the Express server and HTTP tests.
- [frontend](frontend/README.md) contains the React dashboard and production build configuration.
- [Project overview](docs/project-overview.md) describes ownership, matching, queuing and operating limits.

## Build and test

From the repository root with a C++17 compiler and CMake on PATH:

```powershell
cmake -S dsa-engine -B dsa-engine/build/cmake-debug -DCMAKE_BUILD_TYPE=Debug
cmake --build dsa-engine/build/cmake-debug --config Debug
ctest --test-dir dsa-engine/build/cmake-debug -C Debug --output-on-failure
```

Use a Debug configuration so the assertion-based tests run. The demo target is `smart_parking_dsa_engine`. Its executable is in the build directory or its Debug subdirectory, depending on the generator.

The verified Windows build used MinGW g++ directly. From the repository root, the following builds and runs the demo and each test with assertions enabled:

```powershell
$build = New-Item -ItemType Directory -Force dsa-engine/build/manual
$core = 'BTree','BPlusTree','ParkingService','ReservationService','ChargingService','ParkingApplication' |
    ForEach-Object { "dsa-engine/src/$_.cpp" }
foreach ($source in (@(Get-Item dsa-engine/src/main.cpp) + @(Get-ChildItem dsa-engine/tests/*_test.cpp))) {
    $exe = Join-Path $build.FullName ($source.BaseName + '.exe')
    g++ -std=c++17 -O2 -Wall -Wextra -Wpedantic -pthread -I dsa-engine/include @core $source.FullName -o $exe
    if ($LASTEXITCODE) { throw "Build failed for $source" }
    & $exe
    if ($LASTEXITCODE) { throw "Run failed for $source" }
}
```

At the engine checkpoint `6051017`, all six C++ tests and the demo had passed with g++. CMake/CTest verification is pending. For the backend, run `npm test` in `backend/`.

## Performance and recovery

Run npm run build:engine in backend before starting the updated server. This builds parking_worker_v4 with support for tracking every assignment from queue dispatch. Restart the local Express process to load the new integration. The administrator Engine performance page shows offline [before and after measurements](docs/PERFORMANCE_OPTIMIZATION.md). See [benchmark methodology](docs/BENCHMARKS.md) for the original run.
