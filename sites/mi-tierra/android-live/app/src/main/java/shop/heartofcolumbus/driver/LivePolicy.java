package shop.heartofcolumbus.driver;

/** Every address decision the app makes. Pure Java, exact matches only, so it can be tested off device. */
public final class LivePolicy {
    private LivePolicy() {}
    public static final String ORIGIN = "https://mitierra.heartofcolumbus.shop";
    public static final String ENTRY = ORIGIN + "/driver.html";
    private static final String DATABASE = "https://jpsxgpnpopuczwqqfwft.supabase.co";

    /** The only page this app shows, and the only page that may ask for location. */
    public static boolean isEntry(String url) { return ENTRY.equals(url); }
    public static boolean isOrigin(String origin) { return ORIGIN.equals(origin); }
    /** Requests the page itself may make. The site's content security policy says the same. */
    public static boolean mayLoad(String url) {
        return url != null && (url.startsWith(ORIGIN + "/") || url.startsWith(DATABASE + "/"));
    }
    /** The page may store one sign-in token of ordinary characters and size, nothing else. */
    public static boolean isSaveSignIn(String message) { return message != null && message.matches("save:[A-Za-z0-9._~+/=\\-]{8,4096}"); }
    /** Google Maps directions open in Maps. */
    public static boolean isDirections(String url) {
        return url != null && url.length() <= 4000
            && url.matches("https://www\\.google\\.com/maps/dir/\\?[A-Za-z0-9%&=+_.*~\\-]+");
    }
    /** Phone links open the dialer with the number filled in; the driver still presses call. */
    public static String dialable(String url) {
        if (url == null || !url.matches("tel:(\\+|%2B)?([0-9().\\- ]|%20){7,30}")) return null;
        String number = url.substring(4).replace("%2B", "+").replace("%20", "").replaceAll("[^0-9+]", "");
        return number.matches("\\+?[0-9]{7,15}") ? "tel:" + number : null;
    }
}
