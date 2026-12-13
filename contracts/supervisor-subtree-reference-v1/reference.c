/* HOST_REFERENCE_ONLY; synthetic finite serialized publication boundary. */
static unsigned subtree(unsigned n){unsigned m=1u<<n;for(unsigned j=n+1;j<7;j++)if(m&(1u<<((j-1)/2)))m|=1u<<j;return m;}
unsigned long long transition(unsigned m,unsigned f,unsigned op,unsigned n,unsigned stage,unsigned mode){
 unsigned a=m,b=m,c=m,r=0,bit=1u<<n;
 if(op==1){if(m&bit){f|=m&(mode==6?bit:subtree(n));r=1;}}
 else if(n && !(m&bit)){
   unsigned parent=1u<<((n-1)/2);
   if(((m&parent)||mode==7)&&(!(f&parent)||mode==1)){
     a|=bit;if(stage!=1){b|=bit;if(stage!=2)c|=bit;}
     if(!stage)r=1;
     else {if(mode!=2)a=m;if(mode!=3)b=m;if(mode!=4)c=m;
       if(mode==5){unsigned sibling=1u<<((n%2)?n+1:n-1);a&=~sibling;b&=~sibling;c&=~sibling;}}
   }
 }
 return (unsigned long long)r|((unsigned long long)a<<1)|((unsigned long long)b<<8)|((unsigned long long)c<<15)|((unsigned long long)f<<22);
}
#ifndef __wasm__
#include <stdio.h>
#include <stdlib.h>
int main(int argc,char**argv){if(argc!=2)return 2;unsigned mode=(unsigned)atoi(argv[1]),m,f,op,n,stage;while(scanf("%u%u%u%u%u",&m,&f,&op,&n,&stage)==5){unsigned long long x=transition(m,f,op,n,stage,mode);printf("%llu %llu %llu %llu %llu\n",x&1,(x>>1)&127,(x>>8)&127,(x>>15)&127,(x>>22)&127);}return ferror(stdin)||ferror(stdout);}
#endif
