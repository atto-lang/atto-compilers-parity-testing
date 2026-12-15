#include "atto/array_physical_layout.hpp"
#include "oreslang/runtime/DopHeterogeneousLayout.hpp"
#include <iostream>
#include <stdexcept>
namespace f=atto::forge::array_layout;
namespace l=oreslang::dop;
static void require(bool ok){if(!ok)throw std::runtime_error("quota profile mismatch");}
int main(){
  std::size_t cases=0,decisions=0,cells=0;
  const auto max=std::numeric_limits<std::uint64_t>::max();
  for(auto widths:std::vector<std::vector<std::uint32_t>>{{1,2,8},{1,2,4,8}})do{
    std::vector<f::FieldSpec> fs;std::vector<l::FieldSpec> ls;
    for(auto w:widths){fs.push_back({w,w});ls.push_back({w,w});}
    for(std::uint64_t n:{0,1,2,3,5,7,8,9,17,33})for(unsigned k=0;k<3;++k)
      for(std::uint32_t lanes=1;lanes<=(k==2?1024u:1u);lanes*=2){
        const auto fk=static_cast<f::Kind>(k);const auto lk=static_cast<l::HeterogeneousLayout>(k);
        const auto fp=f::make_plan(fs,n,fk,lanes);require(bool(fp));
        const l::HeterogeneousPlan lp(lk,n,ls,lanes);
        const auto extent=lp.physical_bytes(),reserved=lp.aligned_reservation_bytes();
        const auto alignment=lp.allocation_alignment();
        require(fp->occupied_bytes==extent&&fp->allocation_bytes==reserved&&fp->allocation_alignment==alignment);
        for(std::uint64_t row=0;row<n;++row)for(std::uint32_t j=0;j<ls.size();++j){require(fp->field_offset(j,row)==lp.absolute_address(row,j));++cells;}
        for(auto quota:std::vector<std::uint64_t>{extent?extent-1:0,extent,reserved?reserved-1:0,reserved,max})for(unsigned p=0;p<2;++p){
          const auto fq=p?f::QuotaProfile::aligned_reservation:f::QuotaProfile::occupied;
          const auto lq=p?l::QuotaProfile::AlignedReservation:l::QuotaProfile::Occupied;
          const auto forge=f::make_plan(fs,n,fk,lanes,quota,max,fq);
          bool llvm=false;
          try{const l::HeterogeneousPlan plan(lk,n,ls,lanes,{},max,quota,lq);llvm=true;require(plan.charged_bytes()==(p?reserved:extent));}catch(const std::length_error&){}
          require(bool(forge)==llvm);
          if(forge)require(forge->charged_bytes==(p?reserved:extent));
          std::cout<<extent<<' '<<alignment<<' '<<quota<<' '<<p<<' '<<llvm<<'\n';++decisions;
        }
        ++cases;
      }
  }while(std::next_permutation(widths.begin(),widths.end()));
  require(cases==3900&&decisions==39000&&cells==125970);
  std::cerr<<"NATIVE_QUOTA_DIFFERENTIAL_PASS cases="<<cases<<" decisions="<<decisions<<" cells="<<cells<<'\n';
}
