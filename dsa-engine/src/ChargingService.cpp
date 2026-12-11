#include "ChargingService.hpp"

#include <cmath>
#include <stdexcept>

namespace smart_parking {

double ChargingService::charging_duration(double energy_kwh, double power_kw) {
    if (!std::isfinite(energy_kwh) || !std::isfinite(power_kw) ||
        energy_kwh < 0 || power_kw <= 0) {
        throw std::invalid_argument("energy must be finite and nonnegative; power must be finite and positive");
    }
    return energy_kwh / power_kw;
}

}  // namespace smart_parking
