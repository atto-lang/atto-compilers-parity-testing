package dev.oreslang;
import dev.oreslang.runtime.LinkedProgramRunner;
import dev.oreslang.runtime.ExecutionProfile;
import dev.oreslang.runtime.IsolatePolicy;
import org.junit.jupiter.api.Test;
import java.io.ByteArrayOutputStream;
import java.nio.file.Path;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
final class SharedBorrowRangeParityGuestTest {
 @Test void canonicalBorrowRangeGuests() throws Exception {
  Path root=Path.of(System.getenv("ATTO_BORROW_FIXTURES"));
  for(var item:Map.of("positive",42,"changed",1).entrySet()){
   var out=new ByteArrayOutputStream();var err=new ByteArrayOutputStream();
   var result=LinkedProgramRunner.runWithExitStatus(root.resolve(item.getKey()+".atto"),IsolatePolicy.developer(),ExecutionProfile.serverJit(),out,err);
   assertNotNull(result.build());assertEquals(item.getValue().intValue(),result.exitStatus());assertEquals(0,out.size());
  }
  assertThrows(RuntimeException.class,()->LinkedProgramRunner.validate(root.resolve("invalid.atto"),Map.of()));
  System.out.println("BORROW_RANGE_GUEST_PASS java 32 positive assertions, changed expectation, type rejection");
 }
}
