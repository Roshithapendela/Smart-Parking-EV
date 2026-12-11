#include "Database.hpp"

#include <sqlite3.h>
#include <stdexcept>

namespace smart_parking {

Database::Database(const std::string& path) {
    if (path.empty()) throw std::invalid_argument("database path cannot be empty");
    if (sqlite3_open(path.c_str(), &handle_) != SQLITE_OK) {
        const std::string message = handle_ ? sqlite3_errmsg(handle_) : "cannot allocate database connection";
        if (handle_) sqlite3_close(handle_);
        handle_ = nullptr;
        throw std::runtime_error(message);
    }
    try {
        execute("PRAGMA foreign_keys = ON");
    } catch (...) {
        sqlite3_close(handle_);
        handle_ = nullptr;
        throw;
    }
}

Database::~Database() {
    if (handle_) sqlite3_close_v2(handle_);
}

void Database::execute(const std::string& sql) {
    char* error = nullptr;
    if (sqlite3_exec(handle_, sql.c_str(), nullptr, nullptr, &error) != SQLITE_OK) {
        const std::string message = error ? error : sqlite3_errmsg(handle_);
        sqlite3_free(error);
        throw std::runtime_error(message);
    }
}

}  // namespace smart_parking
