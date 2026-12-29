package shop.heartofcolumbus.driver;

public final class LivePolicyTest {
    private static int tests;
    private static void check(boolean condition) { tests++; if (!condition) throw new AssertionError("Live policy test " + tests); }
    public static void main(String[] args) {
        String entry = "https://mitierra.heartofcolumbus.shop/driver.html";
        check(LivePolicy.isEntry(entry));
        for (String bad : new String[]{null, "", entry + "?mode=training", entry + "#x", entry + "/", "http://mitierra.heartofcolumbus.shop/driver.html",
            "https://mitierra.heartofcolumbus.shop:8443/driver.html", "https://user@mitierra.heartofcolumbus.shop/driver.html", "https://mitierra.heartofcolumbus.shop.evil.test/driver.html",
            "https://mitierra.heartofcolumbus.shop/dashboard.html", "https://heartofcolumbus.shop/driver.html", "about:blank", "javascript:alert(1)"}) check(!LivePolicy.isEntry(bad));
        check(LivePolicy.isOrigin("https://mitierra.heartofcolumbus.shop"));
        for (String bad : new String[]{null, "null", "http://mitierra.heartofcolumbus.shop", "https://heartofcolumbus.shop", "https://x.mitierra.heartofcolumbus.shop"}) check(!LivePolicy.isOrigin(bad));
        check(LivePolicy.mayLoad("https://mitierra.heartofcolumbus.shop/app/driver.mjs"));
        check(LivePolicy.mayLoad("https://jpsxgpnpopuczwqqfwft.supabase.co/rest/v1/rpc/mt_driver_jobs"));
        for (String bad : new String[]{null, "https://mitierra.heartofcolumbus.shop.evil.test/a", "https://jpsxgpnpopuczwqqfwft.supabase.co@evil.test/", "https://other.supabase.co/rest", "file:///data/x", "content://x/y"}) check(!LivePolicy.mayLoad(bad));
        check(LivePolicy.isDirections("https://www.google.com/maps/dir/?api=1&destination=1430+E+Tenth%2C+Columbus&travelmode=driving&waypoints=a%7Cb"));
        for (String bad : new String[]{null, "https://www.google.com/maps/dir/", "https://www.google.com/search?q=x", "https://www.google.com.evil.test/maps/dir/?a=1", "intent://www.google.com/maps/dir/?a=1", "https://www.google.com/maps/dir/?a=1#x;end"}) check(!LivePolicy.isDirections(bad));
        check("tel:+18125550100".equals(LivePolicy.dialable("tel:+1%20(812)%20555-0100")));
        check("tel:8125550100".equals(LivePolicy.dialable("tel:812-555-0100")));
        for (String bad : new String[]{null, "tel:", "tel:*%2306%23", "tel:911;x", "sms:8125550100", "tel:12345678901234567"}) check(LivePolicy.dialable(bad) == null);
        check(LivePolicy.isSaveSignIn("save:v1.Mabc-DEF.123~x"));
        for (String bad : new String[]{null, "save:", "save:short", "open", "save:has space in it", "save:line\nbreak12345", "save:" + "a".repeat(4097)}) check(!LivePolicy.isSaveSignIn(bad));
        System.out.println("PASS: " + tests + " live policy checks");
    }
}
