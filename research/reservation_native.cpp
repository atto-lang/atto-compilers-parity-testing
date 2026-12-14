#include "oreslang/runtime/DopHeterogeneousLayout.hpp"
#include <algorithm>
#include <iostream>
using namespace oreslang::dop;
using Groups=std::vector<std::vector<std::uint32_t>>;
int main() {
    std::size_t cases=0,cells=0,segments=0;
    const auto emit=[&](HeterogeneousLayout k,std::uint64_t n,const std::vector<FieldSpec>& f,std::uint32_t lanes,const Groups& groups){
        const HeterogeneousPlan p(k,n,f,lanes,groups);
        std::cout<<"P "<<cases++<<' '<<p.physical_bytes()<<' '<<p.total_bytes()<<' '<<p.allocation_alignment()<<' '<<p.aligned_reservation_bytes()<<'\n';
        for(const auto& s:p.segments()){
            std::cout<<"S "<<s.base<<' '<<s.bytes<<' '<<s.stride<<' '<<s.alignment<<'\n';++segments;
        }
        for(std::uint64_t row=0;row<n;++row)for(std::uint32_t field=0;field<f.size();++field){
            const auto c=p.address(row,field);std::uint64_t offset=0;
            if(!p.try_absolute_address(row,field,&offset)||offset!=p.absolute_address(row,field))throw std::runtime_error("checked address mismatch");
            std::cout<<"C "<<c.segment<<' '<<c.byte_offset<<' '<<offset<<'\n';++cells;
        }
    };
    using K=HeterogeneousLayout;
    for(std::uint32_t a=1;a<=4096;a*=2)for(std::uint32_t b=1;b<=4096;b*=2)
        for(std::uint64_t n:{0,1,2,3,5,7,8,9,17,33}){
            const std::vector<FieldSpec> f{{std::min(a,2u),a},{std::min(b,4u),b},{1,1}};
            emit(K::AoS,n,f,1,{});emit(K::SoA,n,f,1,{});
            for(std::uint32_t w=1;w<=1024;w*=2)emit(K::AoSoA,n,f,w,{});
            emit(K::SoAoS,n,f,1,{{2,0},{1}});emit(K::SoAoS,n,f,1,{{1},{0},{2}});
        }
    if(cases!=25350||cells!=646425||segments!=33800)return 1;
    std::cout<<"END "<<cases<<' '<<cells<<' '<<segments<<'\n';
}
