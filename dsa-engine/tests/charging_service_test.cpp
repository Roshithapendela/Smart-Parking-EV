#include "ChargingService.hpp"

#include <cassert>
#include <limits>
#include <stdexcept>

int main() {
    using smart_parking::ChargingService;
    assert(ChargingService::charging_duration(30, 10) == 3);
    assert(ChargingService::charging_duration(0, 10) == 0);
    for (double power : {0.0, -1.0, std::numeric_limits<double>::infinity()}) {
        bool rejected = false;
        try { ChargingService::charging_duration(10, power); }
        catch (const std::invalid_argument&) { rejected = true; }
        assert(rejected);
    }
    bool rejected = false;
    try { ChargingService::charging_duration(-1, 10); }
    catch (const std::invalid_argument&) { rejected = true; }
    assert(rejected);
}
