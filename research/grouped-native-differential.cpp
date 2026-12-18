#include "atto/grouped_array_layout.hpp"
#include "oreslang/runtime/DopHeterogeneousLayout.hpp"
#include <algorithm>
#include <iostream>
#include <numeric>
#include <stdexcept>
namespace f=atto::forge::array_layout;
namespace l=oreslang::dop;
using Groups=std::vector<std::vector<std::uint32_t>>;
void require(bool value){if(!value)throw std::runtime_error("grouped backend mismatch");}
int main(){
  std::size_t cases=0,cells=0,segments=0,padded=0,quota_diff=0;
  for(const auto& widths:{std::vector<std::uint32_t>{1,8,2},std::vector<std::uint32_t>{1,8,2,4}}){
    std::vector<f::FieldSpec> fs;std::vector<l::FieldSpec> ls;
    for(auto w:widths){fs.push_back({w,w});ls.push_back({w,w});}
    std::vector<std::uint32_t> order(widths.size());std::iota(order.begin(),order.end(),0u);
    do{for(std::uint32_t cuts=0;cuts<(1u<<(widths.size()-1));++cuts){
      Groups groups(1);
      for(std::size_t i=0;i<order.size();++i){groups.back().push_back(order[i]);if(i+1<order.size()&&(cuts&(1u<<i)))groups.emplace_back();}
      for(std::uint64_t n:{0,1,2,3,5,7,8,9,17,33}){
        auto fp=f::GroupedPlan::make(fs,n,groups);require(bool(fp));
        l::HeterogeneousPlan lp(l::HeterogeneousLayout::SoAoS,n,ls,1,groups);
        require(fp->occupied_bytes()==lp.physical_bytes());
        const auto a=fp->allocation_alignment(), extent=lp.physical_bytes();
        const auto reserved=extent+(a-extent%a)%a;
        require(fp->allocation_bytes()==reserved);
        require(fp->segments().size()==lp.segments().size());
        for(std::size_t s=0;s<fp->segments().size();++s){
          const auto& x=fp->segments()[s];const auto& y=lp.segments()[s];
          require(x.base==y.base&&x.bytes==y.bytes&&x.stride==y.stride&&x.alignment==y.alignment);++segments;
        }
        for(std::uint64_t row=0;row<n;++row)for(std::size_t field=0;field<widths.size();++field){
          std::uint64_t checked=0;require(lp.try_absolute_address(row,static_cast<std::uint32_t>(field),&checked));
          require(fp->field_offset(field,row)==checked&&checked==lp.absolute_address(row,static_cast<std::uint32_t>(field)));++cells;
        }
        if(reserved!=extent){
          ++padded;
          require(!f::GroupedPlan::make(fs,n,groups,extent));
          require(l::HeterogeneousPlan(l::HeterogeneousLayout::SoAoS,n,ls,1,groups,extent,extent).physical_bytes()==extent);++quota_diff;
        }
        require(bool(f::GroupedPlan::make(fs,n,groups,reserved)));
        require(l::HeterogeneousPlan(l::HeterogeneousLayout::SoAoS,n,ls,1,groups,reserved,reserved).physical_bytes()==extent);
        ++cases;
      }
    }}while(std::next_permutation(order.begin(),order.end()));
  }
  require(cases==2160&&cells==71400&&padded==653&&quota_diff==653);
  std::cout<<"GROUPED_PARITY_PASS cases="<<cases<<" cells="<<cells<<" segments="<<segments<<" padding_and_quota_differences="<<quota_diff<<'\n';
}
