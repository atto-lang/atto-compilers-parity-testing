import java.util.List;
import dev.oreslang.runtime.HeterogeneousDataLayout.Field;
import dev.oreslang.runtime.HeterogeneousDataLayout.Kind;
import dev.oreslang.runtime.HeterogeneousDataLayout.Plan;
import java.io.BufferedWriter;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;

public final class ReservationJava {
    private static long cases,cells,segments;
    private static void emit(PrintWriter out,Kind kind,long rows,List<Field> fields,int lanes,List<List<Integer>> groups){
        var p=new Plan(kind,rows,fields,lanes,groups,Long.MAX_VALUE,Long.MAX_VALUE);
        out.println("P "+cases+++" "+p.physicalBytes()+" "+p.totalBytes()+" "+p.allocationAlignment()+" "+p.alignedReservationBytes());
        for(var s:p.segments()){
            out.println("S "+s.base()+" "+s.bytes()+" "+s.stride()+" "+s.alignment());segments++;
        }
        for(long row=0;row<rows;row++)for(int field=0;field<fields.size();field++){
            var c=p.address(row,field);
            out.println("C "+c.segment()+" "+c.byteOffset()+" "+p.absoluteAddress(row,field));cells++;
        }
    }
    public static void main(String[] args){
        var out=new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out)));
        for(int a=1;a<=4096;a*=2)for(int b=1;b<=4096;b*=2)
            for(long n:new int[]{0,1,2,3,5,7,8,9,17,33}){
                var f=List.of(new Field(Math.min(a,2),a),new Field(Math.min(b,4),b),new Field(1,1));
                emit(out,Kind.AOS,n,f,1,List.of());emit(out,Kind.SOA,n,f,1,List.of());
                for(int w=1;w<=1024;w*=2)emit(out,Kind.AOSOA,n,f,w,List.of());
                emit(out,Kind.SOAOS,n,f,1,List.of(List.of(2,0),List.of(1)));emit(out,Kind.SOAOS,n,f,1,List.of(List.of(1),List.of(0),List.of(2)));
            }
        if(cases!=25350||cells!=646425||segments!=33800)throw new AssertionError("unexpected matrix coverage");
        out.println("END "+cases+" "+cells+" "+segments);out.flush();
        if(out.checkError())throw new IllegalStateException("output failed");
    }
}
