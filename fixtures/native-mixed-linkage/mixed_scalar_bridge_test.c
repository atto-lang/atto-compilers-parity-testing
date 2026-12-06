/* Independent controls for malformed and full-width outcomes.
 * The stubs deliberately return invalid outcomes; no untrusted code loading.
 */
#include <assert.h>
#include "mixed_scalar_bridge.c"
static uint32_t selector;
#ifdef FORGE_TO_CLIF
void FORGE_B(struct forge_outcome *out,int64_t a,int64_t b,int64_t c,int64_t d) {
    (void)a;(void)b;(void)c;(void)d;
    switch(selector){
    case 0:*out=(struct forge_outcome){INT64_C(4294967298),0,0};break;
    case 1:*out=(struct forge_outcome){99,0,65537};break;
    case 2:*out=(struct forge_outcome){99,0,65538};break;
    case 3:*out=(struct forge_outcome){99,1,0};break;
    case 4:*out=(struct forge_outcome){99,0,UINT64_C(4294967296)};break;
    case 5:break;
    }
}
int main(void){
    for(selector=0;selector<6;selector++){
        int64_t out=-17;
        uint32_t s=CLIF_B(0,0,0,0,&out);
        assert(s==(selector<=2?selector:3));
        assert(out==(selector==0?INT64_C(4294967298):-17));
    }
    return 0;
}
#else
uint32_t CLIF_B(int64_t a,int64_t b,int64_t c,int64_t d,int64_t *out){
    (void)a;(void)b;(void)c;(void)d;
    *out=selector==0?INT64_C(4294967298):99;
    return selector<=2?selector:selector==3?3:UINT32_MAX;
}
int main(void){
    for(selector=0;selector<6;selector++){
        struct forge_outcome out={-17,99,99};
        FORGE_B(&out,0,0,0,0);
        assert(out.value==(selector==0?INT64_C(4294967298):0));
        assert(out.tag==0);
        assert(out.effect==(selector==0?0:selector==1?65537:selector==2?65538:65539));
    }
    return 0;
}
#endif
