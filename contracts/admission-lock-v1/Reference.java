import java.io.*;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.atomic.AtomicInteger;
public final class Reference {
  static final int[][] orders={{0,1,2},{0,2,1},{1,0,2},{1,2,0},{2,0,1},{2,1,0}};
  static final long MAX=-1L;
  final CyclicBarrier phase=new CyclicBarrier(4);
  final AtomicInteger turn=new AtomicInteger();
  final Object lock=new Object();
  final String[] log=new String[3];
  long rank,g,v,child,ga,va,gb,vb; int flags,fail,order,mut,n;
  boolean fenced,occupied,stop;
  void await(){try{phase.await();}catch(Exception e){throw new IllegalStateException(e);}}
  static String u(long x){return Long.toUnsignedString(x);}
  void worker(int id){for(;;){await();if(stop)return;
    if(order<6)for(;;){int t=turn.get();if(t<3&&orders[order][t]==id)break;Thread.onSpinWait();}
    synchronized(lock){int status=4;
      if(id==2){if(mut!=3||v!=MAX)fenced=true;if(v!=MAX||mut==4)v++;}
      else if((flags&1)==0||(fenced&&mut!=1)||(occupied&&mut!=2)||(fail&(1<<id))!=0)status=1;
      else if(g!=(id==0?ga:gb)||(mut!=5&&v!=(id==0?va:vb)))status=2;
      else if(g==MAX||v==MAX||rank==MAX)status=3;
      else{status=0;g++;v++;child=rank+1;occupied=true;}
      log[n++]=id+" "+status+" "+u(g)+" "+u(v)+" "+u(child)+" "+(fenced?1:0)+" "+(occupied?1:0);
    }
    if(order<6)turn.incrementAndGet();await();
  }}
  void run() throws Exception{
    Thread[] ts=new Thread[3];for(int i=0;i<3;i++){final int id=i;ts[i]=new Thread(()->worker(id));ts[i].start();}
    try(var in=new BufferedReader(new InputStreamReader(System.in));var out=new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out)))){
      for(String line;(line=in.readLine())!=null;){String[] x=line.split(" ");if(x.length!=11)throw new IllegalArgumentException();
        rank=Long.parseUnsignedLong(x[0]);g=Long.parseUnsignedLong(x[1]);v=Long.parseUnsignedLong(x[2]);ga=Long.parseUnsignedLong(x[3]);va=Long.parseUnsignedLong(x[4]);gb=Long.parseUnsignedLong(x[5]);vb=Long.parseUnsignedLong(x[6]);flags=Integer.parseInt(x[7]);fail=Integer.parseInt(x[8]);order=Integer.parseInt(x[9]);mut=Integer.parseInt(x[10]);
        child=0;fenced=(flags&2)!=0;occupied=(flags&4)!=0;n=0;turn.set(0);await();await();out.println(String.join(" ",log));
      }
    }finally{stop=true;await();for(Thread t:ts)t.join();}
  }
  public static void main(String[] a)throws Exception{new Reference().run();}
}
