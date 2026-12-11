#include "ChargingService.hpp"
#include "ReservationService.hpp"

#include <cassert>
#include <limits>
#include <stdexcept>

int main() {
    using smart_parking::ChargingService;
    smart_parking::ParkingService parking;
    assert(parking.add({"EV", true, true, 1, 100}));
    assert(parking.add({"REGULAR", true, false, 1, 100}));
    ChargingService service(parking);
    const smart_parking::Charger charger{"C1", "EV", true, "CCS", 50};
    assert(service.add(charger));
    assert(!service.add(charger));
    assert(service.find("C1")->power_kw == 50);
    assert(service.available().size() == 1);
    assert(parking.set_availability("EV", false));
    assert(service.available().empty());
    assert(service.update({"C1", "EV", false, "CCS", 75}));
    assert(service.find("C1")->power_kw == 75);
    assert(service.remove("C1"));
    assert(!service.remove("C1"));
    bool invalid_slot = false;
    try { service.add({"C2", "REGULAR", true, "CCS", 50}); }
    catch (const std::invalid_argument&) { invalid_slot = true; }
    assert(invalid_slot);
    assert(parking.set_availability("EV", true));
    assert(parking.add({"EV2", true, true, 2, 100}));
    assert(parking.add({"EV3", true, true, 2, 100}));
    assert(service.add({"B", "EV", true, "CCS", 50}));
    assert(service.add({"A", "EV2", true, "CCS", 50}));
    assert(service.add({"FAST", "EV3", true, "CCS", 100}));
    assert(service.match("CCS", 40)->id == "A");
    assert(service.match("CCS", 75)->id == "FAST");
    assert(!service.match("CHAdeMO", 10));
    assert(!service.match("CCS", 101));
    assert(parking.set_availability("EV2", false));
    assert(service.match("CCS", 40)->id == "B");
    smart_parking::ReservationService reservations(parking);
    smart_parking::Booking reserved;
    reserved.id = "booking";
    reserved.parking_slot_id = "EV";
    reserved.customer_id = "customer";
    reserved.start_time = 100;
    reserved.end_time = 200;
    assert(reservations.create(reserved));
    assert(service.match_for_interval("CCS", 40, 150, 160, reservations)->id == "FAST");
    assert(service.match_for_interval("CCS", 40, 200, 210, reservations)->id == "B");
    assert(reservations.cancel("booking"));
    assert(service.match_for_interval("CCS", 40, 150, 160, reservations)->id == "B");
    smart_parking::ParkingService other_parking;
    smart_parking::ReservationService other_reservations(other_parking);
    bool wrong_parking = false;
    try { service.match_for_interval("CCS", 40, 150, 160, other_reservations); }
    catch (const std::invalid_argument&) { wrong_parking = true; }
    assert(wrong_parking);
    bool invalid_match = false;
    try { service.match("", 10); } catch (const std::invalid_argument&) { invalid_match = true; }
    assert(invalid_match);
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
    rejected = false;
    try {
        ChargingService::charging_duration(std::numeric_limits<double>::max(),
                                            std::numeric_limits<double>::min());
    } catch (const std::invalid_argument&) { rejected = true; }
    assert(rejected);
}
