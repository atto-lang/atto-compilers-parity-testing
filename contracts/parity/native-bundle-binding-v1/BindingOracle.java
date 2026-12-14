import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
class BindingOracle {
  static byte[] bytes(String s) { return s.getBytes(StandardCharsets.UTF_8); }
  static String hash(byte[] b) throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b)); }
  public static void main(String[] args) throws Exception {
    var stream=MessageDigest.getInstance("SHA-256");
    for(int i=0;i<64;i++)for(int j=0;j<64;j++) {
      String m="atto.native.bundle.v1\nobject-sha256="+hash(bytes("object:"+i+":é\0"))+"\nsource-map-sha256="+hash(bytes("map:"+j+":é\0"))+"\n";
      if(bytes(m).length!=184)throw new AssertionError();stream.update(bytes(m));
    }
    System.out.println("bindings=4096; aggregate="+HexFormat.of().formatHex(stream.digest()));
  }
}
