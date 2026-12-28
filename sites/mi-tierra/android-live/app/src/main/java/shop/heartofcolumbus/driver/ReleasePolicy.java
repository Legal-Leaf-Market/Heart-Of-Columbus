package shop.heartofcolumbus.driver;

/** Pure, fail-closed update validation. Only this app ID, signed by the same key, can ever be offered. */
public final class ReleasePolicy {
    private ReleasePolicy() {}
    private static final String HEX = "[0-9a-f]{64}";
    public static boolean isDriveView(String url) {
        return url != null && url.matches("https://drive\\.google\\.com/file/d/[A-Za-z0-9_-]{10,100}/view");
    }
    public static boolean shouldOffer(boolean enabled, long installedVersion,
            String installedPackage, String installedSigner, long version, String name,
            String packageId, String signer, String apkHash) {
        return enabled && version > installedVersion && version <= 2100000000L
            && "shop.heartofcolumbus.driver".equals(installedPackage)
            && installedPackage.equals(packageId)
            && installedSigner != null && installedSigner.matches(HEX)
            && installedSigner.equals(signer) && apkHash != null && apkHash.matches(HEX)
            && name != null && name.matches("[0-9][0-9A-Za-z.\\-]{0,49}");
    }
}
