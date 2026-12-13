#include "atto/grouped_array_layout.hpp"
#include "oreslang/runtime/DopHeterogeneousLayout.hpp"
#include <iostream>
#include <numeric>
#include <stdexcept>
#include <string_view>
namespace f=atto::forge::array_layout;
namespace l=oreslang::dop;
static void require(bool v){if(!v)throw std::runtime_error("grouped quota parity mismatch");}
int main(int argc,char** argv){
  if(argc>2||(argc==2&&std::string_view(argv[1])!="--records"))return 2;
  const bool records=argc==2;
  std::size_t cases=0,decisions=0,cells=0,segments=0,gaps=0;
  const auto max=std::numeric_limits<std::uint64_t>::max();
  for(const auto& widths:std::vector<std::vector<std::uint32_t>>{{1,8,2},{1,8,2,4}}){
    std::vector<f::FieldSpec> fs;std::vector<l::FieldSpec> ls;
    for(auto w:widths){fs.push_back({w,w});ls.push_back({w,w});}
    std::vector<std::uint32_t> order(widths.size());std::iota(order.begin(),order.end(),0u);
    do{for(unsigned cuts=0;cuts<(1u<<(widths.size()-1));++cuts){
      std::vector<std::vector<std::uint32_t>> groups(1);
      for(std::size_t i=0;i<order.size();++i){groups.back().push_back(order[i]);if(i+1<order.size()&&(cuts&(1u<<i)))groups.emplace_back();}
      for(std::uint64_t n:{0,1,2,3,5,7,8,9,17,33}){
        auto fp=f::GroupedPlan::make(fs,n,groups);require(bool(fp));
        l::HeterogeneousPlan lp(l::HeterogeneousLayout::SoAoS,n,ls,1,groups);
        const auto extent=lp.physical_bytes(),reserved=lp.aligned_reservation_bytes();
        require(fp->occupied_bytes()==extent&&fp->allocation_bytes()==reserved&&fp->allocation_alignment()==lp.allocation_alignment());
        require(fp->segments().size()==lp.segments().size());
        for(std::size_t i=0;i<lp.segments().size();++i){const auto& a=fp->segments()[i];const auto& b=lp.segments()[i];require(a.base==b.base&&a.bytes==b.bytes&&a.stride==b.stride&&a.alignment==b.alignment);++segments;}
        for(std::uint64_t row=0;row<n;++row)for(std::uint32_t field=0;field<widths.size();++field){require(fp->field_offset(field,row)==lp.absolute_address(row,field));++cells;}
        if(extent!=reserved)++gaps;
        const auto check=[&](std::uint64_t q,unsigned profile){
          auto forge=f::GroupedPlan::make(fs,n,groups,q,max,profile?f::QuotaProfile::aligned_reservation:f::QuotaProfile::occupied);
          bool llvm=false;try{l::HeterogeneousPlan p(l::HeterogeneousLayout::SoAoS,n,ls,1,groups,max,q,profile?l::QuotaProfile::AlignedReservation:l::QuotaProfile::Occupied);llvm=true;require(p.charged_bytes()==(profile?reserved:extent));}catch(const std::length_error&){}
          require(bool(forge)==llvm&&llvm==(q>=(profile?reserved:extent)));
          if(forge)require(forge->charged_bytes()==(profile?reserved:extent));
          if(records)std::cout<<extent<<' '<<lp.allocation_alignment()<<' '<<q<<' '<<profile<<' '<<llvm<<'\n';
          ++decisions;
        };
        for(std::uint64_t q=extent?extent-1:0;q<=reserved;++q)for(unsigned profile:{0u,1u})check(q,profile);
        if(records)for(unsigned profile:{0u,1u})check(max,profile);
        if(extent!=reserved)require(!f::GroupedPlan::make(fs,n,groups,extent,extent,f::QuotaProfile::occupied));
        ++cases;
      }
    }}while(std::next_permutation(order.begin(),order.end()));
  }
  require(cases==2160&&cells==71400&&segments==5280&&gaps==653);
  (records?std::cerr:std::cout)<<"GROUPED_QUOTA_DIFFERENTIAL_PASS cases="<<cases<<" decisions="<<decisions<<" cells="<<cells<<" segments="<<segments<<" gaps="<<gaps<<'\n';
}
