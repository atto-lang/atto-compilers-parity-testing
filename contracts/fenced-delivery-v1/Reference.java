import java.io.*;
public class Reference {
 static String result(int status,int p,long g,long s,int a){return status+" "+p+" "+Long.toUnsignedString(g)+" "+Long.toUnsignedString(s)+" "+a;}
 static String step(int p,long g,long s,int a,int op,long rg,long rs,int m){
  int status=0;
  if(op==1||op==2){if(a!=0&&(m==1||rg==g)&&(m==2||rs==s)){a=0;status=op==1&&(p==0||m==3)?2:1;}}
  else if(rg==g){switch(op){
   case 0:if(p==0&&a==0&&(s!=-1L||m==5)){s++;a=1;status=1;}break;
   case 3:if(p==0){p=1;status=1;}break;
   case 4:if(p==1&&(a==0||m==4)){p=2;status=1;}break;
   case 5:if(p==2&&(g!=-1L||m==6)){g++;s=0;p=0;status=1;}break;
   default:break;
  }}return result(status,p,g,s,a);
 }
 public static void main(String[] args)throws Exception{var in=new BufferedReader(new InputStreamReader(System.in));var out=new BufferedWriter(new OutputStreamWriter(System.out));String line;while((line=in.readLine())!=null){var v=line.split(" ");if(v.length!=8)throw new IllegalArgumentException();out.write(step(Integer.parseInt(v[0]),Long.parseUnsignedLong(v[1]),Long.parseUnsignedLong(v[2]),Integer.parseInt(v[3]),Integer.parseInt(v[4]),Long.parseUnsignedLong(v[5]),Long.parseUnsignedLong(v[6]),Integer.parseInt(v[7])));out.newLine();}out.flush();}
}
