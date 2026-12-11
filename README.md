# Smart Parking & EV Charging Allocation System

A C++ data-structures engine for a future smart-parking application. The project will manage parking slots, reservations, and EV charging allocation using custom B-Tree and B+ Tree indexes.

## Problem statement

Parking facilities need fast, reliable ways to locate slots, track availability, and allocate limited EV chargers. Linear scans become less practical as the number of slots and requests grows.

## Project objectives

- Manage uniquely identified parking slots.
- Find available slots efficiently, including ordered and range-based searches.
- Support reservations and EV charging allocation in later milestones.
- Compare custom tree indexes with linear-search baselines.

## Why B-Tree and B+ Tree?

- **B-Tree** will be the primary index for unique parking-slot IDs. Its balanced, multiway structure is appropriate for efficient lookup, insertion, and deletion.
- **B+ Tree** will maintain ordered availability information. Leaf nodes are linked, making ordered scans and range queries efficient.

Both structures will be implemented from scratch as a learning-focused part of this project; they are currently declarations only.

## Technology stack

- DSA engine: C++17 and CMake
- Future backend: Node.js and Express.js
- Future frontend: React.js
- Future storage: SQLite
- Version control: Git and GitHub

## Project structure

```text
smart-parking-ev/
├── README.md
├── .gitignore
├── docs/
│   └── project-overview.md
├── frontend/                 # Planned React dashboard
│   └── src/
│       ├── components/
│       ├── pages/
│       ├── services/
│       ├── hooks/
│       ├── assets/
│       └── styles/
├── backend/                  # Planned Node.js / Express API
│   └── src/
│       ├── config/
│       ├── controllers/
│       ├── routes/
│       ├── services/
│       ├── models/
│       ├── middleware/
│       └── utils/
└── dsa-engine/
    ├── CMakeLists.txt
    ├── include/
    │   ├── BTree.hpp
    │   ├── BPlusTree.hpp
    │   └── Models.hpp
    ├── src/
    │   ├── main.cpp
    │   ├── BTree.cpp
    │   └── BPlusTree.cpp
    └── tests/
        ├── btree_test.cpp
        └── bplustree_test.cpp
```

## Build and run on Windows

Install a C++17-capable compiler (such as MinGW-w64 G++) and CMake, and ensure both are on `PATH`. From the project root in the VS Code terminal:

```powershell
cmake -S dsa-engine -B dsa-engine/build
cmake --build dsa-engine/build
.\dsa-engine\build\smart_parking_dsa_engine.exe
```

If CMake selects a different generator, the executable may be inside a configuration subfolder such as `Debug`.

## Current development status

- [x] Initial C++17 project layout and CMake configuration
- [x] Minimal domain models
- [x] B-Tree and B+ Tree interfaces
- [ ] B-Tree algorithms
- [ ] B+ Tree algorithms
- [ ] Parking and reservation workflows
- [ ] EV charging allocation
- [ ] Benchmarks
- [ ] Node.js backend, React frontend, and SQLite integration

## Roadmap

1. Implement and unit-test B-Tree lookup, insertion, and deletion.
2. Implement and unit-test B+ Tree lookup, updates, and range queries.
3. Build parking, booking, and charger allocation services over the indexes.
4. Add benchmarks and reporting.
5. Connect the engine to the planned backend, frontend, and SQLite persistence.
