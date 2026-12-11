#include "ParkingService.hpp"

#include <cassert>
#include <stdexcept>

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
}
