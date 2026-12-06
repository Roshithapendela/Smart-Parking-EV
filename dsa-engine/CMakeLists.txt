cmake_minimum_required(VERSION 3.16)

project(SmartParkingDsaEngine VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(smart_parking_trees
    src/BTree.cpp
    src/BPlusTree.cpp
)

target_include_directories(smart_parking_trees
    PUBLIC
        ${CMAKE_CURRENT_SOURCE_DIR}/include
)

add_executable(smart_parking_dsa_engine src/main.cpp)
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

    add_test(NAME btree_test COMMAND btree_test)
    add_test(NAME bplustree_test COMMAND bplustree_test)
endif()
