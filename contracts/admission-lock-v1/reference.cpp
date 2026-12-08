// HOST_REFERENCE_ONLY: mutex-protected supervisor admission and fence.
#include <array>
#include <atomic>
#include <barrier>
#include <cstdint>
#include <iostream>
#include <mutex>
#include <thread>
#include <limits>
using U=uint64_t;
constexpr U MAX=std::numeric_limits<U>::max();
constexpr int perms[6][3]={{0,1,2},{0,2,1},{1,0,2},{1,2,0},{2,0,1},{2,1,0}};
struct Input {U rank,g,v,ga,va,gb,vb; unsigned flags,fail,order,mut;};
struct State {U g,v,child; bool fenced,occupied;};
struct Event {unsigned id,status; State s;};
int main(){
  Input in{}; State s{}; std::array<Event,3> log{}; unsigned n=0;
  std::mutex mu; std::barrier phase(4); std::atomic<unsigned> turn{0}; bool stop=false;
  auto worker=[&](unsigned id){for(;;){phase.arrive_and_wait(); if(stop)return;
    if(in.order<6) for(;;){unsigned t=turn.load(std::memory_order_acquire);if(t<3 && perms[in.order][t]==int(id))break;std::this_thread::yield();}
    {std::lock_guard lock(mu); unsigned status=4;
      if(id==2){if(in.mut!=3 || s.v!=MAX)s.fenced=true; if(s.v!=MAX || in.mut==4)++s.v;}
      else if(!(in.flags&1) || (s.fenced&&in.mut!=1) || (s.occupied&&in.mut!=2) || (in.fail&(1u<<id)))status=1;
      else if(s.g!=(id?in.gb:in.ga) || (in.mut!=5 && s.v!=(id?in.vb:in.va)))status=2;
      else if(s.g==MAX || s.v==MAX || in.rank==MAX)status=3;
      else {status=0;++s.g;++s.v;s.child=in.rank+1;s.occupied=true;}
      log[n++]={id,status,s};}
    if(in.order<6)turn.fetch_add(1,std::memory_order_release);
    phase.arrive_and_wait();
  }};
  std::array<std::thread,3> threads{std::thread(worker,0),std::thread(worker,1),std::thread(worker,2)};
  while(std::cin>>in.rank>>in.g>>in.v>>in.ga>>in.va>>in.gb>>in.vb>>in.flags>>in.fail>>in.order>>in.mut){
    s={in.g,in.v,0,bool(in.flags&2),bool(in.flags&4)}; n=0;turn.store(0,std::memory_order_relaxed);
    phase.arrive_and_wait();phase.arrive_and_wait();
    for(const auto& e:log)std::cout<<e.id<<' '<<e.status<<' '<<e.s.g<<' '<<e.s.v<<' '<<e.s.child<<' '<<e.s.fenced<<' '<<e.s.occupied<<' ';
    std::cout<<'\n';
  }
  stop=true;phase.arrive_and_wait();for(auto& t:threads)t.join();return std::cin.eof()?0:1;
}
