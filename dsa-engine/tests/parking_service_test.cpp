#include <random>
#include <map>
#include "ParkingService.hpp"

#include <cassert>
#include <stdexcept>
#include <set>
#include <string>

using namespace smart_parking;

namespace smart_parking {
struct BenchmarkFixture {
    static void simulate_duplicate_key(ParkingService& service, const ParkingSlot& slot) {
        assert(service.availability_->insert(ParkingService::key(slot),slot.id));
    }
};
}

int main() {
    // Force an insertion failure after the old composite key has been removed.
    ParkingService fault;
    assert(fault.add({"fault",true,false,0,10}));
    ParkingSlot changed{"fault",false,false,0,20};
    BenchmarkFixture::simulate_duplicate_key(fault,changed);
    bool rolled_back=false;
    try { fault.update(changed); } catch (const std::logic_error&) { rolled_back=true; }
    assert(rolled_back && fault.indexes_consistent());
    assert(fault.search(true,0,10,10).size()==1 && fault.search(false).empty());
    assert(fault.update(changed) && fault.indexes_consistent());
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

    ParkingService randomized;
    std::map<std::string, smart_parking::ParkingSlot> reference;
    std::mt19937 rng(909);
    for (int step=0;step<12000;++step) {
        const std::string id = "P"+std::to_string(rng()%500);
        auto found = reference.find(id);
        bool present = found != reference.end();
        smart_parking::ParkingSlot slot{id,true,false,int(rng()%5),int(rng()%400)};
        switch (rng()%5) {
        case 0:
            assert(randomized.add(slot)==!present);
            reference.emplace(id,slot);
            break;
        case 1:
            assert(randomized.remove(id)==present);
            reference.erase(id);
            break;
        case 2:
            if (present) slot.is_available=!found->second.is_available;
            assert(randomized.set_availability(id,slot.is_available)==present);
            if (present) found->second.is_available=slot.is_available;
            break;
        case 3:
            if (present) { slot=found->second; slot.supports_ev_charging=!slot.supports_ev_charging; }
            [[fallthrough]];
        default:
            assert(randomized.update(slot)==present);
            if (present) found->second=slot;
        }
        if (step%61==0) {
            assert(randomized.indexes_consistent());
            assert(randomized.list().size()==reference.size());
            std::set<std::string> matches, expected_ids;
            for (const auto& row:randomized.search(true,2,50,300)) matches.insert(row.id);
            for (const auto& [key,row]:reference) {
                const auto actual=randomized.find(key);
                assert(actual && actual->floor==row.floor && actual->hourly_rate_cents==row.hourly_rate_cents);
                assert(actual->supports_ev_charging==row.supports_ev_charging && actual->is_available==row.is_available);
                if (row.floor==2 && row.is_available && row.hourly_rate_cents>=50 && row.hourly_rate_cents<=300)
                    expected_ids.insert(key);
            }
            assert(matches==expected_ids);
        }
    }
}
