#include <stdint.h>
static uint64_t g,s;
static unsigned p,a;
uint64_t get_gen(void){return g;}
uint64_t get_seq(void){return s;}
unsigned get_phase(void){return p;}
unsigned get_active(void){return a;}
// status 0 reject, 1 accepted/no publication, 2 accepted/publication.
unsigned step(unsigned phase,uint64_t gen,uint64_t seq,unsigned active,unsigned op,uint64_t rg,uint64_t rs,unsigned m){
 p=phase;g=gen;s=seq;a=active;
 if(op==1||op==2){if(!a||(m!=1&&rg!=g)||(m!=2&&rs!=s))return 0;a=0;return op==1&&(p==0||m==3)?2:1;}
 if(rg!=g)return 0;
 switch(op){
 case 0:if(p||a||(s==UINT64_MAX&&m!=5))return 0;++s;a=1;return 1;
 case 3:if(p)return 0;p=1;return 1;
 case 4:if(p!=1||(a&&m!=4))return 0;p=2;return 1;
 case 5:if(p!=2||(g==UINT64_MAX&&m!=6))return 0;++g;s=0; p=0;return 1;
 default:return 0;
 }
}
#ifndef __wasm__
#include <stdio.h>
#include <inttypes.h>
int main(void){uint64_t gen,seq,rg,rs;unsigned phase,active,op,m;int n;
 while((n=scanf("%u %" SCNu64 " %" SCNu64 " %u %u %" SCNu64 " %" SCNu64 " %u",&phase,&gen,&seq,&active,&op,&rg,&rs,&m))==8){
 unsigned status=step(phase,gen,seq,active,op,rg,rs,m);
 printf("%u %u %" PRIu64 " %" PRIu64 " %u\n",status,p,g,s,a);}
 return n==EOF?0:1;}
#endif
