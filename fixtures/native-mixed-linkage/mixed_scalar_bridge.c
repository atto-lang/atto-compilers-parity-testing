/* Restricted SysV scalar ABI fixture, not a production loader or trust gate.
 * The selected compiler-produced provider must already be trusted and pinned.
 * The portable result is committed only after checking the complete outcome.
 */
#include <stdint.h>
#include <stddef.h>
#include <limits.h>

struct forge_outcome { int64_t value; uint64_t tag, effect; };
_Static_assert(sizeof(struct forge_outcome)==24,"outcome size");
_Static_assert(offsetof(struct forge_outcome,effect)==16,"effect offset");

static inline uint32_t portable_clif(uint32_t s) {
    return s<=2 ? s : 3;
}
static inline uint32_t portable_forge(struct forge_outcome s) {
    if(s.effect==65537) return 1;
    if(s.effect==65538) return 2;
    return s.effect==0 && s.tag==0 ? 0 : 3;
}
static inline uint64_t forge_effect(uint32_t s) {
    return s==0 ? 0 : s==1 ? 65537 : s==2 ? 65538 : 65539;
}
#if defined(FORGE_TO_CLIF) == defined(CLIF_TO_FORGE)
#error Select exactly one bridge direction
#endif

#define CLIF_B atto_pkg_v1_706b67_322e302e30_62696c6c696e67_76616c7565_i64a0
#define FORGE_B atto_pkg_v1_706b67_322e302e30_62696c6c696e67_76616c7565_forge_outcome0

#ifdef FORGE_TO_CLIF
extern void FORGE_B(struct forge_outcome*,int64_t,int64_t,int64_t,int64_t);
uint32_t CLIF_B(int64_t a,int64_t b,int64_t c,int64_t d,int64_t *out) {
    struct forge_outcome scratch={0,UINT64_MAX,UINT64_MAX};
    FORGE_B(&scratch,a,b,c,d);
    uint32_t status=portable_forge(scratch);
    if(status==0) *out=scratch.value;
    return status;
}
#else
extern uint32_t CLIF_B(int64_t,int64_t,int64_t,int64_t,int64_t*);
void FORGE_B(struct forge_outcome *out,int64_t a,int64_t b,int64_t c,int64_t d) {
    int64_t scratch=0;
    uint32_t status=portable_clif(CLIF_B(a,b,c,d,&scratch));
    /* Forge requires a complete outcome, even on failure. No stale value
       from the provider is consumed; tag=0 is the declared integer variant. */
    *out=(struct forge_outcome){status==0?scratch:0,0,forge_effect(status)};
}
#endif
