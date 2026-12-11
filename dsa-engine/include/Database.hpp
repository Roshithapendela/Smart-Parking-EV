#pragma once

#include <string>

struct sqlite3;

namespace smart_parking {

class Database {
public:
    explicit Database(const std::string& path);
    ~Database();
    Database(const Database&) = delete;
    Database& operator=(const Database&) = delete;

    /** Run trusted schema or transaction statements. Use prepared statements for input. */
    void execute(const std::string& sql);
    sqlite3* handle() const noexcept { return handle_; }

private:
    sqlite3* handle_{nullptr};
};

}  // namespace smart_parking
