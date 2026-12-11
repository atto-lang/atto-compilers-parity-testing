/* Trusted deterministic test provider, not an application consumer.
 * Observe left-to-right short-circuit behavior with real generated consumers.
 */
#include <stdint.h>
#include <stdlib.h>
#define A atto_pkg_v1_706b67_312e302e30_62696c6c696e67_76616c7565_portable_i64a0
#define B atto_pkg_v1_706b67_322e302e30_62696c6c696e67_76616c7565_portable_i64a0
#ifndef TEST_STATUS
#error TEST_STATUS must be defined
#endif
#ifdef FIRST_PROVIDER
uint32_t A(int64_t a,int64_t b,int64_t c,int64_t d,int64_t *out) {
    if(a || b || c || d || !out) _Exit(78);
    *out=39;
    return (uint32_t)TEST_STATUS;
}
#else
uint32_t B(int64_t a,int64_t b,int64_t c,int64_t d,int64_t *out) {
    if(a || b || c || d || !out) _Exit(78);
    _Exit(77);
}
#endif
