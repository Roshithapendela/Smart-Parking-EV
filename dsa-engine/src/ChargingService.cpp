#include "ChargingService.hpp"
#include "InputValidation.hpp"
#include "ReservationService.hpp"

#include <cmath>
#include <stdexcept>

namespace smart_parking {

ChargingService::ChargingService(const ParkingService& parking) : parking_(parking) {}

void ChargingService::validate(const Charger& charger) const {
    require_id(charger.id);
    require_id(charger.parking_slot_id);
    require_connector(charger.connector_type);
    if (charger.id.empty() || charger.parking_slot_id.empty() || charger.connector_type.empty() ||
        !std::isfinite(charger.power_kw) || charger.power_kw <= 0)
        throw std::invalid_argument("invalid charger fields");
    const auto slot = parking_.find(charger.parking_slot_id);
    if (!slot || !slot->supports_ev_charging)
        throw std::invalid_argument("charger requires an existing EV-capable parking slot");
}

bool ChargingService::add(const Charger& charger) {
    validate(charger);
    return chargers_.emplace(charger.id, charger).second;
}

std::optional<Charger> ChargingService::find(const std::string& id) const {
    require_id(id);
    auto it = chargers_.find(id);
    return it == chargers_.end() ? std::nullopt : std::optional<Charger>(it->second);
}

bool ChargingService::update(const Charger& charger) {
    validate(charger);
    auto it = chargers_.find(charger.id);
    if (it == chargers_.end()) return false;
    it->second = charger;
    return true;
}

bool ChargingService::remove(const std::string& id) {
    require_id(id);
    return chargers_.erase(id) != 0;
}

std::vector<Charger> ChargingService::list() const {
    std::vector<Charger> result;
    for (const auto& item : chargers_) result.push_back(item.second);
    return result;
}

std::vector<Charger> ChargingService::available() const {
    std::vector<Charger> result;
    for (const auto& item : chargers_) {
        const auto slot = parking_.find(item.second.parking_slot_id);
        if (item.second.is_available && slot && slot->is_available && slot->supports_ev_charging)
            result.push_back(item.second);
    }
    return result;
}

std::optional<Charger> ChargingService::match(const std::string& connector,
                                              double minimum_power_kw) const {
    require_connector(connector);
    if (connector.empty() || !std::isfinite(minimum_power_kw) || minimum_power_kw <= 0)
        throw std::invalid_argument("connector must be nonempty and minimum power must be positive and finite");

    std::optional<Charger> best;
    for (const auto& charger : available()) {
        if (charger.connector_type != connector || charger.power_kw < minimum_power_kw) continue;
        if (!best || charger.power_kw < best->power_kw ||
            (charger.power_kw == best->power_kw && charger.id < best->id)) {
            best = charger;
        }
    }
    return best;
}

std::optional<Charger> ChargingService::match_for_interval(
        const std::string& connector, double minimum_power_kw, long long start, long long end,
        const ReservationService& reservations) const {
    require_connector(connector);
    if (connector.empty() || !std::isfinite(minimum_power_kw) || minimum_power_kw <= 0 ||
        start >= end)
        throw std::invalid_argument("invalid connector, power, or interval");
    if (!reservations.uses_parking(parking_))
        throw std::invalid_argument("reservation service must use the same parking service");

    std::optional<Charger> best;
    for (const auto& charger : available()) {
        if (charger.connector_type != connector || charger.power_kw < minimum_power_kw ||
            !reservations.is_available(charger.parking_slot_id, start, end)) continue;
        if (!best || charger.power_kw < best->power_kw ||
            (charger.power_kw == best->power_kw && charger.id < best->id)) {
            best = charger;
        }
    }
    return best;
}

double ChargingService::charging_duration(double energy_kwh, double power_kw) {
    if (!std::isfinite(energy_kwh) || !std::isfinite(power_kw) ||
        energy_kwh < 0 || power_kw <= 0) {
        throw std::invalid_argument("energy must be finite and nonnegative; power must be finite and positive");
    }
    const double duration = energy_kwh / power_kw;
    if (!std::isfinite(duration)) {
        throw std::invalid_argument("charging duration is too large");
    }
    return duration;
}

}  // namespace smart_parking
