#include "atto/array_physical_layout.hpp"
#include "oreslang/runtime/DopHeterogeneousLayout.hpp"
#include <algorithm>
#include <iostream>
#include <stdexcept>
namespace f=atto::forge::array_layout;
namespace l=oreslang::dop;
static void require(bool value){if(!value)throw std::runtime_error("mixed extent parity mismatch");}
static bool llvm_admits(l::HeterogeneousLayout kind,std::uint64_t rows,const std::vector<l::FieldSpec>& fields,std::uint32_t lanes,std::uint64_t quota){
    try{(void)l::HeterogeneousPlan(kind,rows,fields,lanes,{},quota,quota);return true;}
    catch(const std::length_error&){return false;}
}
int main(){
    std::size_t cases=0,cells=0,decisions=0,padding=0;
    for(auto widths:std::vector<std::vector<std::uint32_t>>{{1,2,8},{1,2,4,8}}){
        do{
            std::vector<f::FieldSpec> fs;std::vector<l::FieldSpec> ls;
            for(auto w:widths){fs.push_back({w,w});ls.push_back({w,w});}
            for(std::uint64_t n:{0,1,2,3,5,7,8,9,17,33})for(unsigned kind=0;kind<3;++kind){
                for(std::uint32_t lanes=1;lanes<=(kind==2?1024u:1u);lanes*=2){
                    const auto fk=static_cast<f::Kind>(kind);const auto lk=static_cast<l::HeterogeneousLayout>(kind);
                    const auto fp=f::make_plan(fs,n,fk,lanes);require(bool(fp));
                    const l::HeterogeneousPlan lp(lk,n,ls,lanes);
                    const auto extent=lp.physical_bytes();
                    const auto align=static_cast<std::uint64_t>(*std::max_element(widths.begin(),widths.end()));
                    const auto reserved=extent+(align-extent%align)%align;
                    require(fp->occupied_bytes==extent&&fp->allocation_bytes==reserved&&fp->allocation_alignment==align);
                    for(std::uint64_t r=0;r<n;++r)for(std::uint32_t j=0;j<widths.size();++j){
                        require(fp->field_offset(j,r)==lp.absolute_address(r,j));++cells;
                    }
                    if(reserved!=extent)++padding;
                    // Every budget in the gap is an explicit policy difference.
                    // Check the preceding byte, every gap byte, and the reserved boundary.
                    for(std::uint64_t quota=extent?extent-1:0;quota<=reserved;++quota){
                        require(bool(f::make_plan(fs,n,fk,lanes,quota,quota))==(quota>=reserved));
                        require(llvm_admits(lk,n,ls,lanes,quota)==(quota>=extent));
                        decisions+=2;
                    }
                    ++cases;
                }
            }
        }while(std::next_permutation(widths.begin(),widths.end()));
    }
    require(cases==3900&&cells==125970&&padding==145);
    std::cout<<"MIXED_EXTENT_POLICY_PASS cases="<<cases<<" cells="<<cells<<" padding="<<padding<<" quota_decisions="<<decisions<<'\n';
}
