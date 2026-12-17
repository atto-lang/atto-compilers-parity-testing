#include "array_physical_layout.hpp"
#include <iostream>
using namespace atto::forge::array_layout;
int main() {
    unsigned kind, width;
    std::uint64_t rows;
    while (std::cin >> kind >> width >> rows) {
        auto p = make_plan({{1,1},{8,8},{2,2}}, rows, static_cast<Kind>(kind), width);
        if (!p) { std::cout << "reject\n"; continue; }
        if (p->field_offset(0, rows) || p->field_offset(3, 0) || rows > 2048) return 2;
        std::cout << p->occupied_bytes << ' ' << p->allocation_bytes << ' '
                  << p->allocation_alignment << ' ' << p->record_stride.value_or(p->tile_stride.value_or(0));
        for (unsigned i=0; i<rows; ++i)
            for (unsigned j=0; j<3; ++j)
                std::cout << ' ' << p->field_offset(j,i).value();
        std::cout << '\n';
    }
    return std::cin.eof() ? 0 : 1;
}
