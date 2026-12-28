package shop.heartofcolumbus.driver;

public final class ReleasePolicyTest {
    private static final String SIGNER = "a".repeat(64), HASH = "b".repeat(64);
    private static final String APP = "shop.heartofcolumbus.driver";
    private static int tests;
    private static void check(boolean condition) {
        tests++;
        if (!condition) throw new AssertionError("Release policy test " + tests);
    }
    private static boolean offer(boolean enabled, long version, String app, String signer, String hash, String name) {
        return ReleasePolicy.shouldOffer(enabled, 2, APP, SIGNER, version, name, app, signer, hash);
    }
    public static void main(String[] args) {
        check(offer(true, 3, APP, SIGNER, HASH, "0.1.2"));
        check(!offer(false, 3, APP, SIGNER, HASH, "0.1.2"));
        check(!offer(true, 2, APP, SIGNER, HASH, "0.1.2"));
        check(!offer(true, 1, APP, SIGNER, HASH, "0.1.2"));
        check(!offer(true, 2100000001L, APP, SIGNER, HASH, "0.1.2"));
        check(!offer(true, 3, "shop.heartofcolumbus.driver.training", SIGNER, HASH, "0.1.2"));
        check(!offer(true, 3, APP, HASH, HASH, "0.1.2"));
        check(!offer(true, 3, APP, SIGNER, "bad", "0.1.2"));
        check(!offer(true, 3, APP, SIGNER, HASH, "bad name"));
        check(ReleasePolicy.isDriveView("https://drive.google.com/file/d/Example12345/view"));
        check(!ReleasePolicy.isDriveView("https://drive.google.com.evil.test/file/d/Example12345/view"));
        check(!ReleasePolicy.isDriveView("http://drive.google.com/file/d/Example12345/view"));
        check(!ReleasePolicy.isDriveView("https://drive.google.com/file/d/Example12345/view?x=1"));
        check(!ReleasePolicy.isDriveView(""));
        System.out.println("PASS: " + tests + " release policy checks");
    }
}
