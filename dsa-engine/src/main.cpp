#include <iostream>
#include <string>

#include "BPlusTree.hpp"
#include "BTree.hpp"

int main() {
    std::cout << "================================\n";
    std::cout << " Smart Parking DSA Engine\n";
    std::cout << "================================\n\n";
    smart_parking::BTree slotIdIndex(3);
    const std::string slotIds[] = {
        "P1-A-010", "P1-A-020", "P2-B-010", "P2-B-020", "P3-C-010"};
    for (const std::string& slotId : slotIds) {
        slotIdIndex.insert(slotId);
    }

    smart_parking::BPlusTree availabilityIndex(4);
    availabilityIndex.insert("AVAILABLE|1|2000|P1-A-010", "P1-A-010");
    availabilityIndex.insert("AVAILABLE|1|2500|P1-A-020", "P1-A-020");
    availabilityIndex.insert("AVAILABLE|2|3000|P2-B-010", "P2-B-010");
    availabilityIndex.insert("OCCUPIED|2|2000|P2-B-020", "P2-B-020");

    std::cout << "B-Tree implementation: Ready\n";
    std::cout << "B+ Tree implementation: Ready\n\n";
    std::cout << "Find slot P2-B-010: "
              << (slotIdIndex.search("P2-B-010") ? "found" : "not found") << "\n";
    std::cout << "Find slot P9-X-999: "
              << (slotIdIndex.search("P9-X-999") ? "found" : "not found") << "\n";

    std::cout << "All slot IDs: ";
    for (const std::string& slotId : slotIdIndex.traverse()) {
        std::cout << slotId << ' ';
    }
    std::cout << "\nAvailable floor-1 slots: ";
    for (const std::string& slotId : availabilityIndex.range_query(
             "AVAILABLE|1|0000|", "AVAILABLE|1|9999|~")) {
        std::cout << slotId << ' ';
    }
    std::cout << "\n";

    return 0;
}
