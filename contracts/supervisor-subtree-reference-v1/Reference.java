import java.io.*;
public class Reference {
 public static void main(String[] args)throws Exception{
  int mode=Integer.parseInt(args[0]);try(var in=new BufferedReader(new InputStreamReader(System.in))){for(String line;(line=in.readLine())!=null;){
   String[] v=line.split(" ");int m=Integer.parseInt(v[0]),f=Integer.parseInt(v[1]),op=Integer.parseInt(v[2]),n=Integer.parseInt(v[3]),stage=Integer.parseInt(v[4]);int a=m,b=m,c=m,r=0,bit=1<<n;
   if(op==1&&(m&bit)!=0){r=1;int sub=bit;for(int j=n+1;j<7;j++)if((sub&(1<<((j-1)/2)))!=0)sub|=1<<j;f|=m&(mode==6?bit:sub);}
   if(op==0&&n>0&&(m&bit)==0){int parent=1<<((n-1)/2);if(((m&parent)!=0||mode==7)&&((f&parent)==0||mode==1)){
    a|=bit;if(stage!=1){b|=bit;if(stage!=2)c|=bit;}if(stage==0)r=1;else{if(mode!=2)a=m;if(mode!=3)b=m;if(mode!=4)c=m;if(mode==5){int sib=1<<(n%2==1?n+1:n-1);a&=~sib;b&=~sib;c&=~sib;}}
   }}System.out.println(r+" "+a+" "+b+" "+c+" "+f);
  }}
 }
}
