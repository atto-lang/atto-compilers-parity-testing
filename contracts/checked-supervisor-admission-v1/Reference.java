import java.io.*;
public class Reference {
    static int admission(long r,long g,long v,long eg,long ev,int f,int m){
        if ((f&1)==0 || (f&14)!=0) return 1;
        if ((m!=5 && g!=eg) || (m!=4 && v!=ev)) return 2;
        if ((m!=1 && r==-1L) || (m!=2 && g==-1L) || (m!=3 && v==-1L)) return 3;
        return 0;
    }
    public static void main(String[] args) throws IOException {
        var in=new BufferedReader(new InputStreamReader(System.in));
        String line; var out=new BufferedWriter(new OutputStreamWriter(System.out));
        while((line=in.readLine())!=null){
            String[] a=line.split(" "); if(a.length!=7) throw new IllegalArgumentException("arity");
            long r=Long.parseUnsignedLong(a[0]),g=Long.parseUnsignedLong(a[1]),v=Long.parseUnsignedLong(a[2]);
            int s=admission(r,g,v,Long.parseUnsignedLong(a[3]),Long.parseUnsignedLong(a[4]),Integer.parseInt(a[5]),Integer.parseInt(a[6]));
            long d=s==0?1:0;
            out.write(s+" "+Long.toUnsignedString(r+d)+" "+Long.toUnsignedString(g+d)+" "+Long.toUnsignedString(v+d)+"\n");
        }
        out.flush();
    }
}
