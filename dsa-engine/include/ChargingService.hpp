#pragma once

#include "Models.hpp"
#include "ParkingService.hpp"
#include <optional>
#include <unordered_map>
#include <vector>

namespace smart_parking {

class ReservationService;

class ChargingService {
public:
    explicit ChargingService(const ParkingService& parking);
    bool add(const Charger& charger);
    std::optional<Charger> find(const std::string& id) const;
    bool update(const Charger& charger);
    bool remove(const std::string& id);
    std::vector<Charger> list() const;
    std::vector<Charger> available() const;
    /** Lowest sufficient power, then smallest ID; connector matching is exact. */
    std::optional<Charger> match(const std::string& connector, double minimum_power_kw) const;
    /** Advisory match: callers must coordinate changes before allocating. */
    std::optional<Charger> match_for_interval(const std::string& connector,
                                             double minimum_power_kw,
                                             long long start, long long end,
                                             const ReservationService& reservations) const;
    /** Ideal charging time in hours; energy is kWh and power is kW. */
    static double charging_duration(double energy_kwh, double power_kw);
private:
    const ParkingService& parking_;
    std::unordered_map<std::string, Charger> chargers_;
    void validate(const Charger& charger) const;
};

}  // namespace smart_parking
