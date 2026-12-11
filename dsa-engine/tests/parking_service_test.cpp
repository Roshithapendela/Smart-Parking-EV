#include "ParkingService.hpp"

#include <cassert>
#include <stdexcept>
#include <set>
#include <string>

using namespace smart_parking;

int main() {
    ParkingService service;
    assert(service.indexes_consistent());
    assert(service.add({"A", true, false, 1, 100}));
    assert(service.add({"B", true, true, 2, 250}));
    assert(service.add({"C", false, false, 1, 200}));
    assert(!service.add({"A", true, false, 1, 100}));
    assert(service.find("B")->floor == 2);
    assert(!service.find("missing"));
    assert(service.list().size() == 3);
    assert(service.indexes_consistent());
    assert(service.search(true).size() == 2);
    assert(service.search(true, 1, 50, 150).size() == 1);
    assert(service.search(std::nullopt, std::nullopt, 150, 300).size() == 2);
    assert(service.update({"A", true, false, 3, 400}));
    assert(service.search(true, 1).empty());
    assert(service.search(true, 3, 400, 400).size() == 1);
    assert(service.search(true, 1, 100, 100).empty());
    assert(service.indexes_consistent());
    assert(service.set_availability("A", false));
    assert(service.search(true).size() == 1);
    assert(service.remove("B"));
    assert(!service.remove("B"));
    assert(!service.set_availability("missing", true));
    assert(service.search(true).empty());
    assert(service.search(false).size() == 2);
    assert(service.indexes_consistent());
    assert(!service.update({"missing", true, false, 1, 1}));
    bool rejected = false;
    try { service.search(true, 1, 300, 100); } catch (const std::invalid_argument&) { rejected = true; }
    assert(rejected);
    rejected = false;
    try { service.add({"negative", true, false, -1, 0}); } catch (const std::invalid_argument&) { rejected = true; }
    assert(rejected);
    rejected = false;
    try { service.add({"", true, false, 0, 0}); } catch (const std::invalid_argument&) { rejected = true; }
    assert(rejected);

    // Exercise index splits and removals across multiple floors and rates.
    ParkingService larger;
    for (int i = 0; i < 40; ++i) {
        assert(larger.add({"slot-" + std::to_string(i), i % 2 == 0, false, i % 4, i * 10}));
    }
    assert(larger.indexes_consistent());
    std::set<std::string> expected;
    for (int i = 0; i < 40; ++i) {
        if (i % 4 == 0 && i * 10 >= 100 && i * 10 <= 300) expected.insert("slot-" + std::to_string(i));
    }
    std::set<std::string> actual;
    for (const auto& slot : larger.search(true, 0, 100, 300)) actual.insert(slot.id);
    assert(actual == expected);
    for (int i = 0; i < 40; ++i) {
        const auto id = "slot-" + std::to_string(i);
        if (i % 2 == 0) assert(larger.remove(id));
        else assert(larger.update({id, true, true, 8, 500}));
        assert(larger.indexes_consistent());
    }
    assert(larger.list().size() == 20);
    assert(larger.search(true, 8, 500, 500).size() == 20);
    assert(larger.search(false).empty());
}
