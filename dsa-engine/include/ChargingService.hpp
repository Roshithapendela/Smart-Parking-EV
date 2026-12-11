#pragma once

namespace smart_parking {

class ChargingService {
public:
    /** Ideal charging time in hours; energy is kWh and power is kW. */
    static double charging_duration(double energy_kwh, double power_kw);
};

}  // namespace smart_parking
