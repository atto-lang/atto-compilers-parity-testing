// Trusted host-only assembly adapter; no general namespace resolver.
#include "compiler/call_native.hpp"
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <string>
int main(){
 try {
  std::string s{std::istreambuf_iterator<char>(std::cin),{}};
  if(s.size()>4096)throw std::runtime_error("fixture budget");
  auto m=oresforge::calls::parse(s);
  oresforge::calls::verify(m);
  std::cout<<oresforge::calls::emit_asm(m,oresforge::Arch::X86_64);
  return std::cout?0:1;
 }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
