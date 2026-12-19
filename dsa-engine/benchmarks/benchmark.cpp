#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#include <psapi.h>
#endif
#include "ParkingService.hpp"
#include <algorithm>
#include <chrono>
#include <fstream>
#include <iostream>
#include <random>
#include <stdexcept>
#include <utility>
using namespace smart_parking;
using namespace std;
using Strings = vector<string>;
using Entry = pair<string,string>;
using Clock = chrono::steady_clock;

namespace smart_parking {
struct BenchmarkFixture {
    static string key(const ParkingSlot& slot) { return ParkingService::key(slot); }
    static void seed(ParkingService& service, const vector<ParkingSlot>& slots) {
        unordered_map<string,ParkingSlot> rows;
        for (const auto& slot : slots) rows.emplace(slot.id,slot);
        service.records_ = move(rows);
        service.rebuild_indexes();
    }
};
}

void check(bool condition) {
    if (!condition) throw runtime_error("Benchmark correctness check failed");
}
struct Trial {
    int size, number;
    ostream& output;

    template<class Operation>
    void time(const string& algorithm, const string& operation, int batch, Operation work) {
        const auto start = Clock::now();
        work();
        const double ns = chrono::duration<double,nano>(Clock::now()-start).count();
        check(ns > 0);
        if (number) output << size << ',' << number << ',' << algorithm << ',' << operation
                           << ',' << batch << ',' << static_cast<long long>(ns) << '\n';
    }
};

string slotId(int index) { return "PV-" + to_string(1000000+index); }

void run(Trial trial) {
    const int n = trial.size;
    mt19937 random(81073+n);
    vector<ParkingSlot> slots;
    for (int i=0; i<n; ++i)
        slots.push_back({slotId(i*2), random()%100<65, random()%4==0,
                         int(random()%10), 100+25*int(random()%17)});
    shuffle(slots.begin(),slots.end(),random);
    Strings ids;
    vector<Entry> entries;
    for (const auto& s : slots) {
        ids.push_back(s.id);
        entries.emplace_back(BenchmarkFixture::key(s),s.id);
    }
    Strings linear, sorted;
    BTree tree(3);
    BPlusTree plus(4), ranges(4);
    vector<Entry> ordered;
    trial.time("Linear","Build",1,[&]{linear=ids;});
    trial.time("Sorted","Build",1,[&]{sorted=ids;});
    trial.time("Sorted","Sort",1,[&]{sort(sorted.begin(),sorted.end());});
    trial.time("B-Tree","Build",1,[&]{for(const auto& id:ids) tree.insert(id);});
    trial.time("B+ Tree","Build",1,[&]{for(const auto& id:ids) plus.insert(id,id);});
    trial.time("B+ Tree","Composite build",1,[&]{for(const auto& e:entries) ranges.insert(e.first,e.second);});
    trial.time("Sorted","Composite build",1,[&]{ordered=entries;sort(ordered.begin(),ordered.end());});
    check(tree.traverse()==sorted && plus.range_query("","Z")==sorted && is_sorted(ordered.begin(),ordered.end()));
    ParkingService service;
    BenchmarkFixture::seed(service,slots);
    check(service.indexes_consistent());
    random.seed(19273+trial.number);
    for (string op : {"Hit","Miss","Mixed"}) {
        Strings probes;
        vector<unsigned char> expected;
        for(int i=0;i<512;++i){
            bool hit=op=="Hit" || (op=="Mixed" && i%2==0);
            probes.push_back(slotId(2*(random()%n)+!hit));
            expected.push_back(hit);
        }
        auto lookup=[&](string name,auto search){
            vector<unsigned char> actual(probes.size());
            trial.time(name,op,int(probes.size()),[&]{
                for(size_t i=0;i<probes.size();++i) actual[i]=search(probes[i]);
            });
            check(actual==expected);
        };
        lookup("Linear",[&](const string& id){return find(linear.begin(),linear.end(),id)!=linear.end();});
        lookup("Sorted",[&](const string& id){return binary_search(sorted.begin(),sorted.end(),id);});
        lookup("B-Tree",[&](const string& id){return tree.search(id);});
        lookup("B+ Tree",[&](const string& id){return plus.search(id);});
        if(op=="Mixed") lookup("ParkingService",[&](const string& id){return service.find(id).has_value();});
    }

    for (auto [name,divisor] : vector<pair<string,int>>{{"Small",1000},{"Medium",100},{"Large",10}}) {
        const int count=n/divisor;
        vector<Entry> bounds;
        vector<Strings> expected;
        for(int i=0;i<12;++i){
            int first=random()%(n-count+1);
            bounds.emplace_back(ordered[first].first,ordered[first+count-1].first);
            Strings values;
            for(int j=first;j<first+count;++j) values.push_back(ordered[j].second);
            sort(values.begin(),values.end());
            expected.push_back(move(values));
        }
        auto scan=[&](string algorithm,auto query){
            vector<Strings> actual(bounds.size());
            trial.time(algorithm,name,12,[&]{
                for(size_t i=0;i<bounds.size();++i) actual[i]=query(bounds[i]);
            });
            for(auto& row:actual) sort(row.begin(),row.end());
            check(actual==expected);
        };
        scan("Linear",[&](const Entry& b){
            Strings values;
            for(const auto& e:entries) if(e.first>=b.first && e.first<=b.second) values.push_back(e.second);
            return values;
        });
        scan("Sorted",[&](const Entry& b){
            Strings values;
            auto it=lower_bound(ordered.begin(),ordered.end(),Entry{b.first,""});
            for(;it!=ordered.end() && it->first<=b.second;++it) values.push_back(it->second);
            return values;
        });
        scan("B+ Tree",[&](const Entry& b){return ranges.range_query(b.first,b.second);});
    }

    Strings extra;
    for(int i=0;i<64;++i) extra.push_back(slotId(2*((random()% (n/64))*64+i)+1));
    const Strings sortedReference=sorted;
    auto updates=[&](string name,auto insert,auto erase,auto contents){
        trial.time(name,"Insert",64,[&]{for(const auto& id:extra) insert(id);});
        auto expected=ids;
        expected.insert(expected.end(),extra.begin(),extra.end());
        sort(expected.begin(),expected.end());
        auto result=contents();
        sort(result.begin(),result.end());
        check(result==expected);
        trial.time(name,"Delete",64,[&]{for(const auto& id:extra) erase(id);});
        result=contents();
        sort(result.begin(),result.end());
        check(result==sortedReference);
    };
    updates("Linear",[&](auto& id){linear.push_back(id);},
        [&](auto& id){linear.erase(find(linear.begin(),linear.end(),id));},[&]{return linear;});
    updates("Sorted",[&](auto& id){sorted.insert(lower_bound(sorted.begin(),sorted.end(),id),id);},
        [&](auto& id){sorted.erase(lower_bound(sorted.begin(),sorted.end(),id));},[&]{return sorted;});
    updates("B-Tree",[&](auto& id){tree.insert(id);},[&](auto& id){tree.remove(id);},[&]{return tree.traverse();});
    updates("B+ Tree",[&](auto& id){plus.insert(id,id);},[&](auto& id){plus.remove(id);},[&]{return plus.range_query("","Z");});

    vector<ParkingSlot> matches;
    trial.time("ParkingService","Filter",1,[&]{matches=service.search(true,3);});
    Strings actual,expected;
    for(const auto& s:matches) actual.push_back(s.id);
    for(const auto& s:slots) if(s.is_available && s.floor==3) expected.push_back(s.id);
    sort(actual.begin(),actual.end());sort(expected.begin(),expected.end());
    check(actual==expected);
    ParkingSlot added{extra.front(),true,true,3,200};
    bool ok=false;
    trial.time("ParkingService","Add",1,[&]{ok=service.add(added);});
    check(ok && service.find(added.id).has_value());
    trial.time("ParkingService","Availability",1,[&]{ok=service.set_availability(added.id,false);});
    check(ok && !service.find(added.id)->is_available);
    added.is_available=false;
    added.hourly_rate_cents=350;
    trial.time("ParkingService","Edit",1,[&]{ok=service.update(added);});
    check(ok && service.find(added.id)->hourly_rate_cents==350);
    trial.time("ParkingService","Remove",1,[&]{ok=service.remove(added.id);});
    check(ok && !service.find(added.id) && service.indexes_consistent());
#ifdef _WIN32
    PROCESS_MEMORY_COUNTERS memory{};
    check(GetProcessMemoryInfo(GetCurrentProcess(), &memory, sizeof(memory)));
    if (trial.number) {
        trial.output << n << ',' << trial.number << ",Process,Working set,1," << memory.WorkingSetSize << '\n';
        trial.output << n << ',' << trial.number << ",Process,Peak working set,1," << memory.PeakWorkingSetSize << '\n';
    }
#endif
}
int main(int argc,char** argv){
    if(argc!=2) return 2;
    ofstream out(argv[1]);
    out.exceptions(ios::badbit|ios::failbit);
    out<<"size,trial,algorithm,operation,batch,total_ns_or_bytes\n";
    for(int n:{1000,10000,50000,100000}){
        for(int i=0;i<=5;++i) run({n,i,out});
        out.flush();
        cout<<"Validated "<<n<<" slots"<<endl;
    }
}
