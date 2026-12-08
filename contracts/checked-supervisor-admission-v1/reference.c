#include <stdint.h>
/* HOST_REFERENCE_ONLY. No shared-memory synchronization in this contract. */
uint32_t admission(uint64_t rank, uint64_t gen, uint64_t rev, uint64_t eg, uint64_t er, uint32_t flags, uint32_t mutant) {
    if (!(flags & 1) || (flags & 14)) return 1;
    if ((mutant != 5 && gen != eg) || (mutant != 4 && rev != er)) return 2;
    if ((mutant != 1 && rank == UINT64_MAX) || (mutant != 2 && gen == UINT64_MAX) || (mutant != 3 && rev == UINT64_MAX)) return 3;
    return 0;
}
uint64_t advance(uint64_t value, uint32_t status) { return value + (status == 0); }
#ifndef FREESTANDING
#include <inttypes.h>
#include <stdio.h>
int main(void) {
    uint64_t r,g,v,eg,ev; uint32_t f,m;
    int n;
    while ((n = scanf("%" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu32 " %" SCNu32, &r,&g,&v,&eg,&ev,&f,&m)) == 7) {
        uint32_t s=admission(r,g,v,eg,ev,f,m);
        printf("%" PRIu32 " %" PRIu64 " %" PRIu64 " %" PRIu64 "\n",s,advance(r,s),advance(g,s),advance(v,s));
    }
    return n==EOF ? 0 : 1;
}
#endif
