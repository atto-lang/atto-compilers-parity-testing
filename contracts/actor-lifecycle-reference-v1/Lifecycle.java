import java.io.*;
public class Lifecycle {
    public static void main(String[] args) throws Exception {
        int mode=Integer.parseInt(args[0]);
        try(var input=new BufferedReader(new InputStreamReader(System.in))){
            for(String line;(line=input.readLine())!=null;){
                String[] a=line.split(" ");
                int p=Integer.parseInt(a[0]),g=Integer.parseInt(a[1]),i=Integer.parseInt(a[2]),l=Integer.parseInt(a[3]);
                int op=Integer.parseInt(a[4]),t=Integer.parseInt(a[5]),s=Integer.parseInt(a[6]),b=1<<s,r=0;
                boolean current=t==g, held=(l&b)!=0;
                if(op==0&&current&&p==0&&((mode==3?l:i)&b)==0){i|=b;l|=b;r=1;}
                else if((op==1||op==5)&&(current||mode==2)&&p!=2&&held){l-=b;r=op==5&&(p==0||mode==4)?2:1;}
                else if(op==2&&current&&p==0){p=1;r=1;}
                else if(op==3&&current&&p==1&&(l==0||mode==1)){p=2;r=1;}
                else if(op==4&&current&&p==2&&(g<3||mode==5)){p=0;g=(g+1)%4;i=l=0;r=1;}
                System.out.println((r<<8)|(p<<6)|(g<<4)|(i<<2)|l);
            }
        }
    }
}
