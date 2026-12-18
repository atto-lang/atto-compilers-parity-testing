#include "atto/array_physical_layout.hpp"
#include "oreslang/runtime/DopLayout.hpp"
#include <iostream>
#include <vector>
#include <stdexcept>
namespace forge = atto::forge::array_layout;
namespace llvm = oreslang::dop;
void require(bool value) { if (!value) throw std::runtime_error("layout differential mismatch"); }
int main() {
    std::size_t cases=0, cells=0, mixed=0, padding=0, mixed_cells=0;
    for (std::uint32_t bytes : {1u,2u,4u,8u}) {
        for (std::uint32_t fields=1; fields<=8; ++fields) {
            for (std::uint64_t rows : {0,1,2,3,5,7,8,9,17,33}) {
                for (int kind=0;kind<3;++kind) {
                    for (std::uint32_t lanes=1;lanes<=(kind==2?1024u:1u);lanes*=2) {
                        const auto fp=forge::make_plan(std::vector<forge::FieldSpec>(fields,{bytes,bytes}),rows,static_cast<forge::Kind>(kind),lanes);
                        const llvm::Plan lp(static_cast<llvm::Layout>(kind),rows,fields,bytes,bytes,lanes);
                        require(fp.has_value()&&fp->allocation_bytes==lp.byte_length());
                        for (std::uint64_t row=0;row<rows;++row) for (std::uint32_t f=0;f<fields;++f) {
                            const std::uint64_t index=kind==0?row*fields+f:kind==1?f*rows+row:(row/lanes)*lanes*fields+f*lanes+row%lanes;
                            require(fp->field_offset(f,row)==index*bytes&&lp.byte_offset(row,f)==index*bytes);
                            ++cells;
                        }
                        require(!fp->field_offset(0,rows));require(!fp->field_offset(fields,0));
                        ++cases;
                    }
                }
            }
        }
    }
    // Rows of independent byte-walking oracle: kind, lanes, rows, number of fields,
    // payload extent, field widths, then row-major cell offsets.
    int kind; std::uint32_t lanes,fields; std::uint64_t rows,extent;
    while(std::cin>>kind>>lanes>>rows>>fields>>extent){
        std::vector<forge::FieldSpec> specs;
        for(std::uint32_t f=0;f<fields;++f){std::uint64_t b;require(bool(std::cin>>b));specs.push_back({b,b});}
        const auto p=forge::make_plan(specs,rows,static_cast<forge::Kind>(kind),lanes);
        require(p.has_value());
        // Distinguish physical allocation-wide trailing padding from the last
        // occupied segment extent; record it, do not label sizes identical.
        const auto rounded=extent+(p->allocation_alignment-extent%p->allocation_alignment)%p->allocation_alignment;
        require(p->allocation_bytes==(kind==1?rounded:extent));
        if(p->allocation_bytes!=extent)++padding;
        for(std::uint64_t r=0;r<rows;++r)for(std::uint32_t f=0;f<fields;++f){std::uint64_t offset;require(bool(std::cin>>offset));require(p->field_offset(f,r)==offset);++mixed_cells;}
        ++mixed;
    }
    require(std::cin.eof()&&mixed==390);
    std::cout<<"DIFF_PASS homogeneous_cases="<<cases<<" homogeneous_cells="<<cells<<" mixed_cases="<<mixed<<" mixed_cells="<<mixed_cells<<" padding_differences="<<padding<<'\n';
}
