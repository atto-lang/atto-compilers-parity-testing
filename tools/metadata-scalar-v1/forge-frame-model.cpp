#include "native_stack_envelope.hpp"
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <stdexcept>
using namespace oresforge::calls::stack_envelope;
void require(bool v){if(!v)throw std::runtime_error("frame mismatch");}
// Independent word-by-word path enumeration, not the recurrence in bound().
std::size_t frame_oracle(std::size_t nodes,std::size_t args){
    std::size_t words=0;
    for(std::size_t i=0;i<8 || i<args;++i)++words;
    ++words; // depth
    for(std::size_t i=0;i<nodes;++i)++words;
    if(words%2)++words;
    return words*8+16; // pushed return address and saved frame pointer
}
std::size_t outgoing_oracle(std::size_t args){
    std::size_t words=0;
    for(std::size_t i=4;i<args;++i)++words;
    if(words%2)++words;
    return words*8;
}
void visit(const std::vector<Frame>& g,std::size_t id,unsigned remaining,std::size_t used,std::size_t& peak){
    if(!remaining){peak=std::max(peak,used+8);return;}
    const auto& f=g.at(id);
    used+=frame_oracle(f.nodes,f.args);
    peak=std::max(peak,used);
    for(auto child:f.calls)visit(g,child,remaining-1,used+outgoing_oracle(g.at(child).args),peak);
}
int main(){
    std::size_t frames=0,graphs=0;
    for(std::size_t a=0;a<=16;++a)for(std::size_t n=1;n<=256;++n){
        require(frame_bytes(n,a)==frame_oracle(n,a));
        require(outgoing_bytes(a)==outgoing_oracle(a));
        require(parameter_slots(a)==(a>8?a:8));
        ++frames;
    }
    // All 512 directed graphs on three vertices, all boundary arities,
    // and all three entries at every small exploration depth.
    constexpr std::size_t arities[]={0,4,5,8,9,15,16};
    for(unsigned mask=0;mask<512;++mask)for(auto a:arities)for(auto b:arities)for(auto c:arities){
        std::vector<Frame> g{{4,a,{}},{129,b,{}},{256,c,{}}};
        for(unsigned i=0;i<3;++i)for(unsigned j=0;j<3;++j)if(mask&(1u<<(3*i+j)))g[i].calls.push_back(j);
        for(unsigned d=1;d<=4;++d)for(unsigned entry=0;entry<3;++entry){
            std::size_t peak=0;visit(g,entry,d,32,peak);require(bound(g,entry,d)==peak);++graphs;
        }
    }
    require(bound({Frame{256,16,{0}}},0)==294952);
    require(bound({Frame{256,8,{0}}},0)==278568);
    unsigned denied=0;
    for(auto a:{17u,255u}){try{(void)outgoing_bytes(a);}catch(const std::invalid_argument&){++denied;}try{(void)frame_bytes(1,a);}catch(const std::invalid_argument&){++denied;}}
    require(denied==4);
    std::cout<<"FORGE_FRAME_MODEL frames="<<frames<<" graph_paths="<<graphs<<" denied="<<denied<<" max="<<bound({Frame{256,16,{0}}},0)<<'\n';
}
