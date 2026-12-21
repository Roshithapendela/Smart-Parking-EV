cmake_minimum_required(VERSION 3.16)

project(SmartParkingDsaEngine VERSION 0.1.0 LANGUAGES CXX)

find_package(Threads REQUIRED)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(smart_parking_trees
    src/BTree.cpp
    src/BPlusTree.cpp
    src/ParkingService.cpp
    src/ReservationService.cpp
    src/ChargingService.cpp
    src/ParkingApplication.cpp
)

target_include_directories(smart_parking_trees
    PUBLIC
        ${CMAKE_CURRENT_SOURCE_DIR}/include
)
target_link_libraries(smart_parking_trees PUBLIC Threads::Threads)

# Persistence is optional until SQLite development headers and libraries are installed.
find_package(SQLite3 QUIET)
if(SQLite3_FOUND)
    add_library(smart_parking_database src/Database.cpp)
    target_include_directories(smart_parking_database PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/include)
    target_link_libraries(smart_parking_database PUBLIC SQLite::SQLite3)
endif()

add_executable(smart_parking_dsa_engine src/main.cpp)
add_executable(parking_worker src/worker.cpp)
set_target_properties(parking_worker PROPERTIES OUTPUT_NAME parking_worker_v4)
target_link_libraries(parking_worker PRIVATE smart_parking_trees)
target_link_libraries(smart_parking_dsa_engine PRIVATE smart_parking_trees)

if(MSVC)
    target_compile_options(smart_parking_trees PRIVATE /W4 /permissive-)
    target_compile_options(smart_parking_dsa_engine PRIVATE /W4 /permissive-)
else()
    target_compile_options(smart_parking_trees PRIVATE -Wall -Wextra -Wpedantic)
    target_compile_options(smart_parking_dsa_engine PRIVATE -Wall -Wextra -Wpedantic)
endif()

include(CTest)
if(BUILD_TESTING)
    add_executable(btree_test tests/btree_test.cpp)
    target_link_libraries(btree_test PRIVATE smart_parking_trees)

    add_executable(bplustree_test tests/bplustree_test.cpp)
    target_link_libraries(bplustree_test PRIVATE smart_parking_trees)

    add_executable(parking_service_test tests/parking_service_test.cpp)
    target_link_libraries(parking_service_test PRIVATE smart_parking_trees)
    add_executable(reservation_service_test tests/reservation_service_test.cpp)
    target_link_libraries(reservation_service_test PRIVATE smart_parking_trees)
    add_executable(charging_service_test tests/charging_service_test.cpp)
    target_link_libraries(charging_service_test PRIVATE smart_parking_trees)
    add_executable(parking_application_test tests/parking_application_test.cpp)
    target_link_libraries(parking_application_test PRIVATE smart_parking_trees)

    add_test(NAME btree_test COMMAND btree_test)
    add_test(NAME bplustree_test COMMAND bplustree_test)
    add_test(NAME parking_service_test COMMAND parking_service_test)
    add_test(NAME reservation_service_test COMMAND reservation_service_test)
    add_test(NAME charging_service_test COMMAND charging_service_test)
    add_test(NAME parking_application_test COMMAND parking_application_test)
endif()

add_executable(parkvolt_benchmark EXCLUDE_FROM_ALL benchmarks/benchmark.cpp)
target_link_libraries(parkvolt_benchmark PRIVATE smart_parking_trees)

if(WIN32)
    target_link_libraries(parkvolt_benchmark PRIVATE psapi)
endif()
if(BUILD_TESTING)
    add_executable(model_test tests/model_test.cpp)
    target_link_libraries(model_test PRIVATE smart_parking_trees)
    add_test(NAME model_test COMMAND model_test)
    foreach(suite model_test btree_test bplustree_test parking_service_test reservation_service_test charging_service_test parking_application_test)
        if(MSVC)
            target_compile_options(${suite} PRIVATE /UNDEBUG)
        else()
            target_compile_options(${suite} PRIVATE -UNDEBUG)
        endif()
    endforeach()
endif()
