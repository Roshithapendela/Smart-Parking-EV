#include "ParkingApplication.hpp"
#include <iomanip>
#include <iostream>
#include <sstream>
#include <stdexcept>

using namespace smart_parking;

// Input: operation followed by space-separated hex-encoded UTF-8 arguments.
// Output: zero or more typed rows, then OK, CONFLICT or INVALID.
std::string hex(const std::string& s) {
    const char* digits = "0123456789abcdef";
    std::string out = "x";
    for (unsigned char c : s) { out += digits[c >> 4]; out += digits[c & 15]; }
    return out;
}
std::string unhex(const std::string& s) {
    if (s.empty() || s[0] != 'x' || s.size()%2 != 1) throw std::invalid_argument("encoding");
    std::string out;
    for (size_t i=1; i<s.size(); i+=2) {
        auto pair = s.substr(i,2);
        if (pair.find_first_not_of("0123456789abcdef") != std::string::npos) throw std::invalid_argument("encoding");
        out += static_cast<char>(std::stoi(pair,nullptr,16));
    }
    return out;
}
const char* status(BookingStatus s) {
    if (s == BookingStatus::active) return "active";
    return s == BookingStatus::completed ? "completed" : "cancelled";
}
void snapshot(ParkingApplication& app) {
    for (const auto& s : app.slots())
        std::cout << "slots " << hex(s.id) << ' ' << s.floor << ' ' << s.hourly_rate_cents << ' ' << s.is_available << ' ' << s.supports_ev_charging << ' ' << s.under_maintenance << '\n';
    for (const auto& c : app.chargers())
        std::cout << "chargers " << hex(c.id) << ' ' << hex(c.parking_slot_id) << ' ' << hex(c.connector_type) << ' ' << c.power_kw << '\n';
    for (const auto& b : app.bookings())
        std::cout << "bookings " << hex(b.id) << ' ' << hex(b.parking_slot_id) << ' ' << hex(b.customer_id) << ' ' << b.start_time << ' ' << b.end_time << ' ' << hex(status(b.status)) << '\n';
    for (const auto& s : app.sessions())
        std::cout << "sessions " << hex(s.id) << ' ' << hex(s.customer_id) << ' ' << hex(s.charger_id) << ' ' << hex(s.slot_id) << ' ' << s.start << ' ' << s.expected_end << ' ' << hex(status(s.status)) << '\n';
    for (const auto& q : app.waiting())
        std::cout << "waiting " << hex(q.id) << ' ' << hex(q.customer_id) << ' ' << hex(q.connector) << ' ' << q.power_kw << ' ' << q.energy_kwh << '\n';
}
bool run(ParkingApplication& app, const std::string& op, const std::vector<std::string>& a) {
    if (op=="state") { snapshot(app); return true; }
    if (op=="slot") return app.add_slot({a.at(0),true,a.at(3)=="true",std::stoi(a.at(1)),std::stoi(a.at(2))});
    if (op=="removeSlot") return app.remove_slot(a.at(0));
    if (op=="maintenance") return app.set_maintenance(a.at(0),a.at(1)=="true");
    if (op=="charger") return app.add_charger({a.at(0),a.at(1),true,a.at(2),std::stod(a.at(3))});
    if (op=="removeCharger") return app.remove_charger(a.at(0));
    if (op=="book") {
        Booking b; b.id=a.at(0); b.parking_slot_id=a.at(1); b.customer_id=a.at(2);
        b.start_time=std::stoll(a.at(3)); b.end_time=std::stoll(a.at(4));
        return app.create_reservation(b);
    }
    if (op=="cancelBooking") return app.cancel_reservation(a.at(0));
    if (op=="allocate") return app.allocate(a.at(0),a.at(1),a.at(2),std::stod(a.at(3)),std::stod(a.at(4)),std::stoll(a.at(5)));
    if (op=="enqueue") return app.enqueue({a.at(0),a.at(1),a.at(2),std::stod(a.at(3)),std::stod(a.at(4))});
    if (op=="release") return app.release(a.at(0),a.at(1)=="completed"?BookingStatus::completed:BookingStatus::cancelled);
    if (op=="cancelWait") return app.cancel_waiting(a.at(0));
    if (op=="dispatch") { app.process_waiting(std::stoll(a.at(0))); return true; }
    throw std::invalid_argument("operation");
}
int main() {
    ParkingApplication app;
    std::cout << std::setprecision(17);
    for (std::string line; std::getline(std::cin,line);) {
        try {
            std::istringstream input(line); std::string op, token; input >> op;
            std::vector<std::string> args;
            while (input >> token) args.push_back(unhex(token));
            bool ok = run(app,op,args);
            std::cout << (ok ? "OK" : "CONFLICT") << std::endl;
        } catch (const std::invalid_argument&) { std::cout << "INVALID" << std::endl; }
          catch (const std::out_of_range&) { std::cout << "INVALID" << std::endl; }
    }
}
