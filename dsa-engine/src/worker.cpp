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
    if (s == BookingStatus::expired) return "expired";
    if (s == BookingStatus::active) return "active";
    return s == BookingStatus::completed ? "completed" : "cancelled";
}
void emit(const ParkingSlot& s) {
    std::cout << "slots " << hex(s.id) << ' ' << s.floor << ' ' << s.hourly_rate_cents << ' ' << s.is_available << ' ' << s.supports_ev_charging << ' ' << s.under_maintenance << '\n';
}
void emit(const Charger& c, bool usable) {
    std::cout << "chargers " << hex(c.id) << ' ' << hex(c.parking_slot_id) << ' ' << hex(c.connector_type) << ' ' << c.power_kw << ' ' << c.is_available << ' ' << usable << '\n';
}
void emit(const Booking& b) {
    std::cout << "bookings " << hex(b.id) << ' ' << hex(b.parking_slot_id) << ' ' << hex(b.customer_id) << ' ' << b.start_time << ' ' << b.end_time << ' ' << hex(status(b.status)) << ' ' << b.checked_in << '\n';
}
void emit(const ChargingSession& s) {
    std::cout << "sessions " << hex(s.id) << ' ' << hex(s.customer_id) << ' ' << hex(s.charger_id) << ' ' << hex(s.slot_id) << ' ' << s.start << ' ' << s.expected_end << ' ' << hex(status(s.status)) << '\n';
}
void emit(const ChargingRequest& q) {
    std::cout << "waiting " << hex(q.id) << ' ' << hex(q.customer_id) << ' ' << hex(q.connector) << ' ' << q.power_kw << ' ' << q.energy_kwh << '\n';
}
bool usable(ParkingApplication& app, const Charger& c) {
    const auto slot = app.find_slot(c.parking_slot_id);
    return c.is_available && slot && slot->is_available && slot->supports_ev_charging;
}
struct Missing {};
template<class T> T required(std::optional<T> value) {
    if (!value) throw Missing{};
    return *value;
}
void snapshot(ParkingApplication& app) {
    for (const auto& row : app.slots()) emit(row);
    for (const auto& row : app.chargers()) emit(row, usable(app,row));
    for (const auto& row : app.bookings()) emit(row);
    for (const auto& row : app.sessions()) emit(row);
    for (const auto& row : app.waiting()) emit(row);
}
bool run(ParkingApplication& app, const std::string& op, const std::vector<std::string>& a) {
    auto arg = [&](size_t i)->std::optional<int> {
        if (a.at(i).empty()) return std::nullopt;
        return std::stoi(a[i]);
    };
    if (op=="getSlot") { emit(required(app.find_slot(a.at(0)))); return true; }
    if (op=="getSlots") {
        if (!a.at(0).empty() && !app.find_slot(a[0])) return true;
        std::optional<bool> available;
        if (!a.at(1).empty()) available = a[1]=="available";
        if (!a[0].empty() && a[1].empty() && !arg(2) && !arg(3) && !arg(4)) {
            emit(required(app.find_slot(a[0]))); return true;
        }
        for (const auto& slot : app.search_slots(available,arg(2),arg(3),arg(4))) {
            if (!a[0].empty() && slot.id != a[0]) continue;
            if (a[1]=="occupied" && slot.under_maintenance) continue;
            if (a[1]=="maintenance" && !slot.under_maintenance) continue;
            emit(slot);
        }
        return true;
    }
    if (op=="editSlot" || op=="availability" || op=="maintenance" || op=="removeSlot")
        required(app.find_slot(a.at(0)));
    if (op=="editSlot") return app.edit_slot(a[0],std::stoi(a.at(1)),std::stoi(a.at(2)),a.at(3)=="true");
    if (op=="availability") return app.set_available(a[0],a.at(1)=="true");
    if (op=="getCharger" || op=="editCharger" || op=="chargerStatus" || op=="removeCharger") {
        auto c=required(app.find_charger(a.at(0)));
        if (op=="getCharger") { emit(c,usable(app,c)); return true; }
        if (op=="editCharger") {
            required(app.find_slot(a.at(1)));
            c.parking_slot_id=a[1]; c.connector_type=a.at(2); c.power_kw=std::stod(a.at(3));
            return app.edit_charger(c);
        }
        if (op=="chargerStatus") { c.is_available=a.at(1)=="true"; return app.edit_charger(c); }
    }
    if (op=="getChargers") {
        for(const auto& c : app.chargers()) {
            bool ready=usable(app,c);
            if ((a.at(0).empty() || c.connector_type==a[0]) &&
                (a.at(1).empty() || ready==(a[1]=="true"))) emit(c,ready);
        }
        return true;
    }
    if (op=="getBooking") { emit(required(app.find_booking(a.at(0)))); return true; }
    if (op=="cancelBooking") required(app.find_booking(a.at(0)));
    if (op=="getBookings") { for(const auto& b : app.bookings()) emit(b); return true; }
    if (op=="getSessions") { for(const auto& v : app.sessions()) emit(v); return true; }
    if (op=="getWaiting") { for(const auto& v : app.waiting()) emit(v); return true; }
    if (op=="book" || op=="charger") required(app.find_slot(a.at(1)));
    if (op=="checkIn") return app.check_in(a.at(0),std::stoll(a.at(1)));
    if (op=="expireBooking") return app.expire_reservation(a.at(0),std::stoll(a.at(1)));
    if (op=="completeBooking") return app.complete_reservation(a.at(0));
    if (op=="getIndexCheck") return app.indexes_consistent();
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
// Only the live write path requests projection rows. Journal replay stays silent.
bool apply_write(ParkingApplication& app, const std::string& op, const std::vector<std::string>& args) {
    const bool dispatch = op == "dispatch" || op == "allocate";
    const auto queue = dispatch ? app.waiting() : std::vector<ChargingRequest>{};
    if (!run(app,op,args)) return false;
    if (dispatch) {
        for (const auto& request : queue) {
            if (auto session = app.session(request.id)) emit(*session);
        }
    }
    if (op == "allocate" || op == "release") emit(required(app.session(args.at(0))));
    return true;
}

int main() {
    ParkingApplication app;
    std::cout << std::setprecision(17);
    for (std::string line; std::getline(std::cin,line);) {
        try {
            std::istringstream input(line); std::string op, token; input >> op;
            const bool write = op == "apply";
            if (write) input >> op;
            std::vector<std::string> args;
            while (input >> token) args.push_back(unhex(token));
            bool ok = write ? apply_write(app,op,args) : run(app,op,args);
            std::cout << (ok ? "OK" : "CONFLICT") << std::endl;
        } catch (const Missing&) { std::cout << "MISSING" << std::endl; }
          catch (const std::invalid_argument&) { std::cout << "INVALID" << std::endl; }
          catch (const std::out_of_range&) { std::cout << "INVALID" << std::endl; }
    }
}
